/** Ao subir o servidor, liga as rotinas das notas fiscais e do extrato bancário. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.CREDENCIAIS_CHAVE) return;
  const { rodarRotinaFiscal } = await import("@/lib/fiscal/rotina");
  const { rodarRotinaExtrato } = await import("@/lib/cobranca/extrato");
  const segundos = Number(process.env.FISCAL_ROTINA_SEGUNDOS) || 300;
  setInterval(() => void rodarRotinaFiscal(), segundos * 1000).unref();
  setInterval(() => void rodarRotinaExtrato(), segundos * 1000).unref();
}
