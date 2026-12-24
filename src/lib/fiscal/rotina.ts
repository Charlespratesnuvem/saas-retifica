import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { processarFaturamentos } from "./faturamento";
import { atualizarNota, conferirCertificado, conferirNcms, sincronizarRecebidas } from "./servico";
import { ErroFiscal } from "./tipos";

/** Notas sem resposta final, de todas as empresas. Cada chamada filtra pela empresa da nota. */
async function acompanharNotas() {
  const { data, error } = await createAdminClient()
    .from("notas_fiscais")
    .select("id, tenant_id")
    // XML que não baixou na hora também entra.
    .or("status.eq.processando,and(status.eq.autorizada,xml.is.null),and(status.eq.cancelada,xml_cancelamento.is.null)")
    .lt("tentativa_em", new Date(Date.now() - 60_000).toISOString())
    .gt("tentativa_em", new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order("updated_at")
    .limit(50);
  if (error) throw new Error(`acompanhar: ${error.message}`);
  for (const n of data ?? []) {
    try {
      await atualizarNota(n.tenant_id, n.id);
    } catch (e) {
      console.error("[fiscal] acompanhar", n.id, e instanceof ErroFiscal ? e.message : e);
    }
  }
}

/** Recebidas, validade do certificado e NCM. Uma etapa com erro não impede as outras. */
export async function sincronizarEmpresa(tenantId: string) {
  const erros: string[] = [];
  for (const etapa of [conferirCertificado, sincronizarRecebidas, conferirNcms]) {
    try {
      await etapa(tenantId);
    } catch (e) {
      if (!(e instanceof ErroFiscal)) console.error("[fiscal] sincronizar", tenantId, e);
      erros.push(e instanceof ErroFiscal ? e.message : "Falha inesperada na sincronização.");
    }
  }
  const erro = [...new Set(erros)].join(" ") || null;
  await createAdminClient()
    .from("fiscal_config")
    .update({ sincronizado_em: new Date().toISOString(), sincronizacao_erro: erro })
    .eq("tenant_id", tenantId);
  return erro;
}

let rodando = false;
export async function rodarRotinaFiscal() {
  if (rodando) return;
  rodando = true;
  try {
    try {
      await processarFaturamentos();
    } catch (e) {
      console.error("[faturamento] rotina", e);
    }
    await acompanharNotas();
    const { data, error } = await createAdminClient().rpc("fiscal_reservar_sincronizacao", { p_intervalo: "6 hours", p_limite: 5 });
    if (error) throw new Error(`reservar: ${error.message}`);
    for (const tenant of (data ?? []) as string[]) await sincronizarEmpresa(tenant);
  } catch (e) {
    console.error("[fiscal] rotina", e);
  } finally {
    rodando = false;
  }
}
