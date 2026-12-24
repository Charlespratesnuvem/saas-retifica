import "server-only";
import { decifrar } from "@/lib/cripto";
import { createAdminClient } from "@/lib/supabase/admin";
import { provedorPorId } from "./index";
import {
  ErroFiscal,
  type Ambiente,
  type EmpresaFiscal,
  type EstadoNota,
  type Manifestacao,
  type NotaFiscal,
  type ProvedorFiscal,
} from "./tipos";

/**
 * Conversa com o serviço fiscal em nome da empresa. Usa o service_role porque
 * os tokens não são legíveis por usuários; toda consulta filtra pelo tenantId,
 * que vem da sessão, do token do aviso ou da rotina, nunca do formulário.
 */

/** Depois disso, uma nota que o serviço não conhece é porque não chegou lá. */
const ESPERA_NOTA_MS = 2 * 60_000;

type Conexao = {
  provedor: ProvedorFiscal;
  externaId: string;
  tokenConta: string | null;
  acesso(ambiente: Ambiente): { token: string; ambiente: Ambiente };
};

export async function conexaoFiscal(tenantId: string): Promise<Conexao> {
  const admin = createAdminClient();
  const [{ data: cfg }, { data: cred }] = await Promise.all([
    admin.from("fiscal_config").select("provedor, empresa_externa_id").eq("tenant_id", tenantId).maybeSingle(),
    admin.from("fiscal_credenciais").select("conta_cifrada, homologacao_cifrada, producao_cifrada").eq("tenant_id", tenantId).maybeSingle(),
  ]);
  if (!cfg?.provedor || !cfg.empresa_externa_id || !cred) {
    throw new ErroFiscal("Conecte o serviço de emissão em Configuração fiscal.", true);
  }
  return {
    provedor: provedorPorId(cfg.provedor),
    externaId: cfg.empresa_externa_id,
    tokenConta: cred.conta_cifrada ? decifrar(cred.conta_cifrada, tenantId) : null,
    acesso(ambiente) {
      const cifrado = ambiente === "producao" ? cred.producao_cifrada : cred.homologacao_cifrada;
      if (!cifrado) throw new ErroFiscal("Falta o token deste ambiente. Conecte o serviço de emissão de novo.", true);
      return { token: decifrar(cifrado, tenantId), ambiente };
    },
  };
}

/** Dados da empresa como saem nas notas. Lança se faltar algo obrigatório. */
export async function empresaFiscal(tenantId: string): Promise<EmpresaFiscal> {
  const admin = createAdminClient();
  const [{ data: t }, { data: f }] = await Promise.all([
    admin
      .from("tenants")
      .select("cnpj, razao_social, nome_fantasia, cep, logradouro, numero, complemento, bairro, cidade, uf, codigo_ibge, telefone, email")
      .eq("id", tenantId)
      .single(),
    admin.from("fiscal_config").select("ie, im, regime_tributario").eq("tenant_id", tenantId).single(),
  ]);
  if (!t || !f) throw new Error("Empresa sem configuração fiscal");
  const { cnpj, razao_social, cep, logradouro, numero, bairro, cidade, uf, codigo_ibge } = t;
  if (!cnpj || !razao_social || !cep || !logradouro || !numero || !bairro || !cidade || !uf || !codigo_ibge) {
    throw new ErroFiscal("Complete CNPJ, razão social, endereço e código IBGE em Configurações, Empresa.", true);
  }
  return { ...t, ...f, cnpj, razao_social, cep, logradouro, numero, bairro, cidade, uf, codigo_ibge };
}

async function carregar(tenantId: string, notaId: string) {
  const { data, error } = await createAdminClient()
    .from("notas_fiscais")
    .select("id, tipo, status, ambiente, tentativa_em, xml, xml_cancelamento, caminho_pdf")
    .eq("tenant_id", tenantId)
    .eq("id", notaId)
    .maybeSingle();
  if (error) throw new Error(`nota: ${error.message}`);
  if (!data) throw new ErroFiscal("Nota não encontrada.", true, 404);
  return data as {
    id: string;
    tipo: "nfse" | "nfe";
    status: string;
    ambiente: Ambiente | null;
    tentativa_em: string | null;
    xml: string | null;
    xml_cancelamento: string | null;
    caminho_pdf: string | null;
  };
}

async function montar(tenantId: string, notaId: string): Promise<NotaFiscal> {
  const { data: n, error } = await createAdminClient()
    .from("notas_fiscais")
    .select(
      `id, tipo, finalidade, ambiente, natureza_operacao, valor_bruto, valor_desconto, valor_total, iss_retido, forma_pagamento,
       informacoes, chave_referenciada, serie, numero, aliquotas,
       clientes(tipo, nome, razao_social, cpf_cnpj, indicador_ie, ie, email, telefone, whatsapp, cep, logradouro, numero, complemento, bairro, cidade, uf, codigo_ibge),
       notas_fiscais_itens(*)`,
    )
    .eq("tenant_id", tenantId)
    .eq("id", notaId)
    .order("ordem", { referencedTable: "notas_fiscais_itens" })
    .single();
  if (error) throw new Error(`montar nota: ${error.message}`);
  const c = n.clientes as unknown as Omit<NotaFiscal["destinatario"], "documento"> & {
    tipo: string;
    razao_social: string | null;
    cpf_cnpj: string;
    whatsapp: string | null;
  };
  return {
    referencia: n.id,
    tipo: n.tipo,
    finalidade: n.finalidade,
    ambiente: n.ambiente,
    natureza_operacao: n.natureza_operacao,
    valor_bruto: Number(n.valor_bruto),
    valor_desconto: Number(n.valor_desconto),
    valor_total: Number(n.valor_total),
    iss_retido: n.iss_retido,
    forma_pagamento: n.forma_pagamento,
    informacoes: n.informacoes,
    chave_referenciada: n.chave_referenciada,
    serie: n.serie,
    numero: n.numero,
    aliquotas: n.aliquotas ?? {},
    emitente: await empresaFiscal(tenantId),
    destinatario: { ...c, nome: c.razao_social ?? c.nome, documento: c.cpf_cnpj, telefone: c.telefone ?? c.whatsapp },
    itens: n.notas_fiscais_itens.map((i) => ({
      ...i,
      quantidade: Number(i.quantidade),
      valor_unitario: Number(i.valor_unitario),
      valor_bruto: Number(i.valor_bruto),
      valor_desconto: Number(i.valor_desconto),
    })),
  };
}

const comoTexto = (b: ArrayBuffer) => new TextDecoder("utf-8").decode(b);

/** Grava o que o serviço respondeu. O XML é guardado aqui, e não só lá. */
async function gravar(
  tenantId: string,
  nota: Awaited<ReturnType<typeof carregar>>,
  c: Conexao,
  e: EstadoNota,
  extra: { motivo?: string; user_id?: string } = {},
) {
  if (e.situacao === "processando") return;
  const baixar = async (caminho: string | undefined, guardado: string | null) => {
    if (!caminho || guardado) return undefined;
    try {
      return comoTexto(await c.provedor.baixar(c.acesso(nota.ambiente!), caminho));
    } catch (erro) {
      // A situação vale mesmo sem o arquivo; a rotina busca de novo.
      console.error("[fiscal] xml", nota.id, erro);
      return undefined;
    }
  };
  const [xml, xml_cancelamento] = await Promise.all([
    baixar(e.caminho_xml, nota.xml),
    baixar(e.caminho_xml_cancelamento, nota.xml_cancelamento),
  ]);
  const { error } = await createAdminClient().rpc("nota_gravar_resultado", {
    p_tenant: tenantId,
    p_nota_id: nota.id,
    p_status: e.situacao,
    p_dados: {
      numero: e.numero,
      serie: e.serie,
      chave: e.chave,
      protocolo: e.protocolo,
      link_consulta: e.link_consulta,
      mensagem: e.mensagem,
      caminho_pdf: e.caminho_pdf,
      xml,
      xml_cancelamento,
      ...extra,
    },
  });
  if (error) throw new Error(`gravar nota: ${error.message}`);
}

async function registrar(tenantId: string, notaId: string, tipo: "falha" | "carta_correcao", texto: string, xml?: string, userId?: string) {
  const { error } = await createAdminClient().rpc("nota_registrar_evento", {
    p_tenant: tenantId,
    p_nota_id: notaId,
    p_tipo: tipo,
    p_texto: texto,
    p_xml: xml ?? null,
    p_user: userId ?? null,
  });
  if (error) console.error("[fiscal] evento", error);
}

/** Envia ao serviço a nota já reservada por iniciar_emissao(). */
export async function enviarNota(tenantId: string, notaId: string): Promise<EstadoNota["situacao"]> {
  const nota = await carregar(tenantId, notaId);
  if (nota.status !== "processando" || !nota.ambiente) return nota.status as EstadoNota["situacao"];
  try {
    const c = await conexaoFiscal(tenantId);
    const acesso = c.acesso(nota.ambiente);
    // Uma tentativa anterior pode ter chegado sem que a resposta voltasse.
    let estado = await c.provedor.consultar(acesso, nota.tipo, nota.id);
    if (!estado || estado.situacao === "rejeitada") estado = await c.provedor.enviar(acesso, await montar(tenantId, nota.id));
    await gravar(tenantId, nota, c, estado);
    return estado.situacao;
  } catch (e) {
    const conhecido = e instanceof ErroFiscal;
    if (!conhecido) console.error("[fiscal] enviar", e);
    if (conhecido && e.recusado) {
      const { error } = await createAdminClient().rpc("nota_gravar_resultado", {
        p_tenant: tenantId,
        p_nota_id: nota.id,
        p_status: "rejeitada",
        p_dados: { mensagem: e.message },
      });
      if (error) throw new Error(`gravar recusa: ${error.message}`);
      return "rejeitada";
    }
    // Sem resposta: continua "processando" até a rotina descobrir o que houve.
    await registrar(tenantId, nota.id, "falha", conhecido ? e.message : "Falha inesperada no envio. O sistema vai conferir a situação.");
    return "processando";
  }
}

/** Confere no serviço a situação de verdade da nota. */
export async function atualizarNota(tenantId: string, notaId: string) {
  const nota = await carregar(tenantId, notaId);
  if (!nota.ambiente || nota.status === "rascunho") return;
  const c = await conexaoFiscal(tenantId);
  const estado = await c.provedor.consultar(c.acesso(nota.ambiente), nota.tipo, nota.id);
  if (estado) return gravar(tenantId, nota, c, estado);
  if (nota.status === "processando" && Date.now() - Date.parse(nota.tentativa_em ?? "") > ESPERA_NOTA_MS) {
    await gravar(tenantId, nota, c, { situacao: "rejeitada", mensagem: "A nota não chegou ao serviço de emissão. Envie de novo." });
  }
}

export async function cancelarNota(tenantId: string, notaId: string, motivo: string, userId: string) {
  const nota = await carregar(tenantId, notaId);
  if (nota.status !== "autorizada" || !nota.ambiente) throw new ErroFiscal("Só uma nota autorizada pode ser cancelada.", true);
  const c = await conexaoFiscal(tenantId);
  const acesso = c.acesso(nota.ambiente);
  const antes = await c.provedor.consultar(acesso, nota.tipo, nota.id);
  if (antes?.situacao !== "cancelada") await c.provedor.cancelar(acesso, nota.tipo, nota.id, motivo);
  const depois = await c.provedor.consultar(acesso, nota.tipo, nota.id);
  if (depois?.situacao !== "cancelada") return false;
  await gravar(tenantId, nota, c, depois, { motivo, user_id: userId });
  return true;
}

export async function corrigirNota(tenantId: string, notaId: string, texto: string, userId: string) {
  const nota = await carregar(tenantId, notaId);
  if (nota.tipo !== "nfe" || nota.status !== "autorizada" || !nota.ambiente) {
    throw new ErroFiscal("A carta de correção só vale para NF-e autorizada.", true);
  }
  const c = await conexaoFiscal(tenantId);
  const acesso = c.acesso(nota.ambiente);
  const { caminhoXml } = await c.provedor.cartaCorrecao(acesso, nota.id, texto);
  let xml: string | undefined;
  try {
    if (caminhoXml) xml = comoTexto(await c.provedor.baixar(acesso, caminhoXml));
  } catch (e) {
    console.error("[fiscal] xml da carta", e);
  }
  await registrar(tenantId, nota.id, "carta_correcao", texto, xml, userId);
}

export async function pdfDaNota(tenantId: string, notaId: string) {
  const nota = await carregar(tenantId, notaId);
  if (!nota.ambiente || !nota.caminho_pdf) throw new ErroFiscal("O PDF desta nota ainda não está disponível.", true, 404);
  const c = await conexaoFiscal(tenantId);
  return c.provedor.baixar(c.acesso(nota.ambiente), nota.caminho_pdf);
}

export async function inutilizarNumeros(
  tenantId: string,
  d: { ambiente: Ambiente; serie: number; inicial: number; final: number; justificativa: string },
  userId: string,
) {
  const admin = createAdminClient();
  const c = await conexaoFiscal(tenantId);
  const acesso = c.acesso(d.ambiente);
  const { cnpj } = await empresaFiscal(tenantId);
  const { protocolo, caminhoXml } = await c.provedor.inutilizar(acesso, { cnpj, ...d });
  let xml: string | null = null;
  try {
    if (caminhoXml) xml = comoTexto(await c.provedor.baixar(acesso, caminhoXml));
  } catch (e) {
    console.error("[fiscal] xml da inutilização", e);
  }
  const { error } = await admin.from("fiscal_inutilizacoes").insert({
    tenant_id: tenantId,
    ambiente: d.ambiente,
    serie: d.serie,
    numero_inicial: d.inicial,
    numero_final: d.final,
    justificativa: d.justificativa,
    protocolo: protocolo ?? null,
    xml,
    user_id: userId,
  });
  if (error) throw new Error(`inutilização: ${error.message}`);
}

/** Traz da SEFAZ (pelo serviço) as notas emitidas contra o CNPJ. */
export async function sincronizarRecebidas(tenantId: string) {
  const admin = createAdminClient();
  const c = await conexaoFiscal(tenantId);
  const { cnpj } = await empresaFiscal(tenantId);
  const { data: cfg } = await admin.from("fiscal_config").select("recebidas_versao").eq("tenant_id", tenantId).single();
  let versao = Number(cfg?.recebidas_versao ?? 0);
  let total = 0;
  for (let pagina = 0; pagina < 20; pagina++) {
    const r = await c.provedor.recebidas(c.acesso("producao"), cnpj, versao);
    if (!r.notas.length) break;
    const { data, error } = await admin.rpc("gravar_notas_recebidas", { p_tenant: tenantId, p_notas: r.notas, p_versao: r.versao });
    if (error) throw new Error(`recebidas: ${error.message}`);
    total += Number(data);
    if (r.versao <= versao) break;
    versao = r.versao;
  }
  return total;
}

export async function manifestarRecebida(tenantId: string, chave: string, tipo: Manifestacao, justificativa?: string) {
  const c = await conexaoFiscal(tenantId);
  await c.provedor.manifestar(c.acesso("producao"), chave, tipo, justificativa);
  const { error } = await createAdminClient()
    .from("notas_recebidas")
    .update({ manifestacao: tipo })
    .eq("tenant_id", tenantId)
    .eq("chave", chave);
  if (error) throw new Error(`manifestação: ${error.message}`);
}

export async function xmlRecebida(tenantId: string, chave: string) {
  const c = await conexaoFiscal(tenantId);
  return c.provedor.xmlRecebida(c.acesso("producao"), chave);
}

/** Confere na tabela oficial os NCM ainda não verificados ou verificados há mais de 30 dias. */
export async function conferirNcms(tenantId: string, limite = 40) {
  const admin = createAdminClient();
  const vencido = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("pecas")
    .select("ncm")
    .eq("tenant_id", tenantId)
    .eq("ativo", true)
    .not("ncm", "is", null)
    .or(`ncm_verificado_em.is.null,ncm_verificado_em.lt.${vencido}`)
    .order("ncm_verificado_em", { nullsFirst: true })
    .limit(500);
  if (error) throw new Error(`ncm: ${error.message}`);
  const codigos = [...new Set((data ?? []).map((p) => p.ncm as string))].slice(0, limite);
  if (!codigos.length) return;
  const c = await conexaoFiscal(tenantId);
  for (const ncm of codigos) {
    const valido = await c.provedor.ncmExiste(c.acesso("producao"), ncm);
    // Só marca; quem corrige o código é o contador.
    const { error: e } = await admin
      .from("pecas")
      .update({ ncm_valido: valido, ncm_verificado_em: new Date().toISOString() })
      .eq("tenant_id", tenantId)
      .eq("ncm", ncm);
    if (e) throw new Error(`ncm: ${e.message}`);
  }
}

export async function conferirCertificado(tenantId: string) {
  const c = await conexaoFiscal(tenantId);
  if (!c.tokenConta) return;
  const { cnpj } = await empresaFiscal(tenantId);
  const e = await c.provedor.buscarEmpresa(c.tokenConta, cnpj);
  if (!e?.certificadoValidoAte) return;
  const { error } = await createAdminClient()
    .from("fiscal_config")
    .update({ certificado_valido_ate: e.certificadoValidoAte })
    .eq("tenant_id", tenantId);
  if (error) throw new Error(`certificado: ${error.message}`);
}
