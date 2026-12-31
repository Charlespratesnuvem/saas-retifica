/** Ao subir o servidor, liga as rotinas: resumo diário por e-mail e acompanhamento das notas fiscais. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const { rodarResumos } = await import("@/lib/assistente/resumo");
  const intervaloResumo = Number(process.env.RESUMO_ROTINA_SEGUNDOS) || 300;
  setInterval(() => void rodarResumos(), intervaloResumo * 1000).unref();

  if (!process.env.CREDENCIAIS_CHAVE) return;
  const { rodarRotinaFiscal } = await import("@/lib/fiscal/rotina");
  const segundos = Number(process.env.FISCAL_ROTINA_SEGUNDOS) || 300;
  setInterval(() => void rodarRotinaFiscal(), segundos * 1000).unref();
}
