import "server-only";
import { decifrar } from "@/lib/cripto";
import { createAdminClient } from "@/lib/supabase/admin";
import { provedorPorId } from "./index";
import { ErroCobranca, type EstadoCobranca } from "./tipos";

/**
 * Conversa com o serviço de cobrança em nome da empresa. Usa o service_role
 * porque a chave não é legível por usuários; toda consulta filtra pelo
 * tenantId, que vem da sessão (requireEmpresa), nunca do formulário.
 */

export async function conexao(tenantId: string, integracaoId: string) {
  const { data } = await createAdminClient()
    .from("integracoes_cobranca")
    .select("id, provedor, integracoes_cobranca_credenciais(chave_cifrada)")
    .eq("tenant_id", tenantId)
    .eq("id", integracaoId)
    .maybeSingle();
  const cred = data?.integracoes_cobranca_credenciais as unknown as
    | { chave_cifrada: string | null }
    | { chave_cifrada: string | null }[]
    | null
    | undefined;
  const cifrada = (Array.isArray(cred) ? cred[0] : cred)?.chave_cifrada;
  if (!data || !cifrada) {
    throw new ErroCobranca(
      "A conta em que esta cobrança foi criada está desconectada. Conecte-a de novo ou resolva direto no painel do serviço.",
      true,
    );
  }
  return { provedor: provedorPorId(data.provedor), chave: decifrar(cifrada, tenantId) };
}

async function carregar(tenantId: string, cobrancaId: string) {
  const { data, error } = await createAdminClient()
    .from("cobrancas")
    .select(
      `id, integracao_id, externo_id, metodo, status, valor, vencimento, tentativa_em,
       lancamentos!cobrancas_tenant_id_lancamento_id_fkey(descricao, parcela, parcelas, clientes(id, nome, cpf_cnpj, email, whatsapp, telefone))`,
    )
    .eq("tenant_id", tenantId)
    .eq("id", cobrancaId)
    .maybeSingle();
  if (error) throw new Error(`cobrança: ${error.message}`);
  if (!data) throw new ErroCobranca("Cobrança não encontrada.", true);
  return data;
}

async function gravar(tenantId: string, cobrancaId: string, estado: EstadoCobranca | { situacao: "cancelada"; dados: object }, forcar = false) {
  const { error } = await createAdminClient().rpc("cobranca_gravar_situacao", {
    p_tenant: tenantId,
    p_cobranca_id: cobrancaId,
    p_status: estado.situacao,
    p_dados: estado.dados,
    p_forcar: forcar,
  });
  if (error) throw new Error(`gravar cobrança: ${error.message}`);
}

type ClienteDb = {
  id: string;
  nome: string;
  cpf_cnpj: string;
  email: string | null;
  whatsapp: string | null;
  telefone: string | null;
};

/** Cria no serviço a cobrança já reservada por iniciar_cobranca(). */
export async function enviarCobranca(tenantId: string, cobrancaId: string) {
  const admin = createAdminClient();
  try {
    const cob = await carregar(tenantId, cobrancaId);
    const { provedor, chave } = await conexao(tenantId, cob.integracao_id);

    // Uma tentativa anterior pode ter chegado sem que a resposta voltasse.
    const existente = await provedor.buscarPorReferencia(chave, cob.id);
    if (existente) return await gravar(tenantId, cob.id, existente);

    const lanc = cob.lancamentos as unknown as {
      descricao: string;
      parcela: number;
      parcelas: number;
      clientes: ClienteDb;
    };
    const cliente = lanc.clientes;
    const { data: vinculo } = await admin
      .from("cobranca_clientes")
      .select("externo_id")
      .eq("tenant_id", tenantId)
      .eq("integracao_id", cob.integracao_id)
      .eq("cliente_id", cliente.id)
      .maybeSingle();
    let clienteExternoId = vinculo?.externo_id as string | undefined;
    if (!clienteExternoId) {
      clienteExternoId = await provedor.garantirCliente(chave, {
        id: cliente.id,
        nome: cliente.nome,
        cpf_cnpj: cliente.cpf_cnpj,
        email: cliente.email,
        telefone: (cliente.whatsapp ?? cliente.telefone)?.replace(/\D/g, "") || null,
      });
      const { error } = await admin
        .from("cobranca_clientes")
        .upsert(
          { tenant_id: tenantId, integracao_id: cob.integracao_id, cliente_id: cliente.id, externo_id: clienteExternoId },
          { onConflict: "integracao_id,cliente_id" },
        );
      if (error) console.error("[cobranca] vínculo do cliente", error);
    }

    const criada = await provedor.criarCobranca(chave, {
      clienteExternoId,
      metodo: cob.metodo,
      valor: Number(cob.valor),
      vencimento: cob.vencimento,
      descricao: lanc.parcelas > 1 ? `${lanc.descricao} (${lanc.parcela}/${lanc.parcelas})` : lanc.descricao,
      referencia: cob.id,
    });
    await gravar(tenantId, cob.id, criada);
  } catch (e) {
    const conhecido = e instanceof ErroCobranca;
    if (!conhecido) console.error("[cobranca] enviar", e);
    await admin.rpc("cobranca_falhou", {
      p_tenant: tenantId,
      p_cobranca_id: cobrancaId,
      p_erro: conhecido ? e.message : "Falha inesperada ao criar a cobrança.",
      p_definitivo: conhecido && e.recusado,
    });
    throw e;
  }
}

/** Consulta o serviço e grava a situação de verdade, mesmo que volte atrás. */
export async function atualizarCobranca(tenantId: string, cobrancaId: string) {
  const cob = await carregar(tenantId, cobrancaId);
  const { provedor, chave } = await conexao(tenantId, cob.integracao_id);
  const estado = cob.externo_id
    ? await provedor.consultarCobranca(chave, cob.externo_id)
    : await provedor.buscarPorReferencia(chave, cob.id);
  if (!estado) throw new ErroCobranca("Esta cobrança ainda não existe no serviço. Use \"Tentar de novo\".", true);
  await gravar(tenantId, cob.id, estado, estado.situacao !== null);
}

export async function cancelarCobranca(tenantId: string, cobrancaId: string) {
  const cob = await carregar(tenantId, cobrancaId);
  if (!["criando", "pendente", "vencida"].includes(cob.status)) {
    throw new ErroCobranca("Só uma cobrança em aberto pode ser cancelada.", true);
  }
  if (cob.status === "criando" && cob.tentativa_em && Date.now() - Date.parse(cob.tentativa_em) < 120_000) {
    throw new ErroCobranca("A cobrança está sendo criada. Aguarde um instante.", true);
  }
  const { provedor, chave } = await conexao(tenantId, cob.integracao_id);
  // Confere antes: o cliente pode ter acabado de pagar e o aviso não ter chegado.
  let atual: EstadoCobranca | null;
  try {
    atual = cob.externo_id
      ? await provedor.consultarCobranca(chave, cob.externo_id)
      : await provedor.buscarPorReferencia(chave, cob.id);
  } catch (e) {
    // Já não existe no serviço: basta cancelar aqui.
    if (!(e instanceof ErroCobranca && e.status === 404)) throw e;
    atual = null;
  }
  if (atual && !["pendente", "vencida"].includes(atual.situacao ?? "")) {
    if (atual.situacao) await gravar(tenantId, cob.id, atual, true);
    if (atual.situacao === "cancelada") return;
    throw new ErroCobranca("Esta cobrança mudou de situação no serviço e não foi cancelada. Confira a situação atual.", true);
  }
  if (atual) await provedor.cancelarCobranca(chave, atual.dados.externo_id);
  await gravar(tenantId, cob.id, { situacao: "cancelada", dados: atual ? { externo_id: atual.dados.externo_id } : {} });
}
