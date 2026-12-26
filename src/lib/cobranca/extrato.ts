import "server-only";
import { processarFaturamentos } from "@/lib/fiscal/faturamento";
import { createAdminClient } from "@/lib/supabase/admin";
import { hojeSp } from "@/lib/vendas";
import { atualizarCobranca, conexao } from "./servico";
import { ErroCobranca } from "./tipos";

type Reserva = { tenant_id: string; conta_id: string; integracao_id: string; desde: string };

/** Lê o extrato no serviço, atualiza cobranças com aviso perdido e concilia. */
async function lerConta(r: Reserva) {
  const admin = createAdminClient();
  const { provedor, chave } = await conexao(r.tenant_id, r.integracao_id);
  if (!provedor.listarExtrato) return;
  const { movimentos, saldo } = await provedor.listarExtrato(chave, r.desde, hojeSp());
  const { error } = await admin.rpc("extrato_receber", {
    p_tenant: r.tenant_id,
    p_conta: r.conta_id,
    p_linhas: movimentos,
    p_saldo: saldo,
  });
  if (error) throw new Error(`receber extrato: ${error.message}`);

  const { data: cobrancas, error: erroCobrancas } = await admin.rpc("extrato_cobrancas_desatualizadas", {
    p_tenant: r.tenant_id,
    p_conta: r.conta_id,
  });
  if (erroCobrancas) throw new Error(`cobranças do extrato: ${erroCobrancas.message}`);
  for (const id of (cobrancas ?? []) as string[]) {
    try {
      await atualizarCobranca(r.tenant_id, id);
    } catch (e) {
      console.error("[extrato] cobrança", id, e instanceof ErroCobranca ? e.message : e);
    }
  }
  const { error: erroConciliar } = await admin.rpc("extrato_conciliar", { p_tenant: r.tenant_id });
  if (erroConciliar) throw new Error(`conciliar: ${erroConciliar.message}`);
}

/**
 * Lê as contas cuja vez chegou. Com tenantId, só as da empresa, se a última
 * leitura tiver mais de meio minuto. Devolve quantas leu e os erros.
 */
export async function sincronizarExtratos(tenantId?: string) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("extrato_reservar_sincronizacao", {
    p_intervalo: tenantId ? "30 seconds" : "1 hour",
    p_limite: 5,
    p_tenant: tenantId ?? null,
  });
  if (error) throw new Error(`reservar extrato: ${error.message}`);
  const reservas = (data ?? []) as Reserva[];
  const erros: string[] = [];
  for (const r of reservas) {
    try {
      await lerConta(r);
    } catch (e) {
      const conhecido = e instanceof ErroCobranca;
      if (!conhecido) console.error("[extrato]", r.conta_id, e);
      const erro = conhecido ? e.message : "Falha inesperada ao ler o extrato.";
      erros.push(erro);
      await admin.from("contas_bancarias").update({ erro }).eq("tenant_id", r.tenant_id).eq("id", r.conta_id);
    }
  }
  return { lidas: reservas.length, erros };
}

let rodando = false;
export async function rodarRotinaExtrato() {
  if (rodando) return;
  rodando = true;
  try {
    await sincronizarExtratos();
    const { data, error } = await createAdminClient().rpc("extrato_conciliar_pendentes");
    if (error) throw new Error(`conciliar pendentes: ${error.message}`);
    if (data) await processarFaturamentos();
  } catch (e) {
    console.error("[extrato] rotina", e);
  } finally {
    rodando = false;
  }
}
