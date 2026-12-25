"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import type { ActionResult } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { uuidSchema } from "@/lib/validation/schemas";
import { executarAcao, type TipoAcao } from "@/lib/assistente/acoes";
import { faturarDepois } from "@/lib/fiscal/faturamento";

const VALIDADE = 24 * 3_600_000;

/** Tira a proposta da fila uma única vez: dois toques não executam duas vezes. */
async function decidir(id: string, para: "executando" | "recusada") {
  const ctx = await requireEmpresa(PAPEIS_ASSISTENTE);
  if (!uuidSchema.safeParse(id).success) return null;
  let q = createAdminClient()
    .from("assistente_acoes")
    .update({ status: para, decidida_em: new Date().toISOString() })
    .eq("tenant_id", ctx.empresa.id)
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .eq("status", "pendente");
  if (para === "executando") q = q.gt("created_at", new Date(Date.now() - VALIDADE).toISOString());
  const { data, error } = await q.select("tipo, dados").maybeSingle();
  if (error) throw new Error(`decidir: ${error.message}`);
  return data && { ...data, tenantId: ctx.empresa.id };
}

export async function confirmarAcao(id: string): Promise<ActionResult> {
  const acao = await decidir(id, "executando");
  if (!acao) {
    revalidatePath("/assistente");
    return { ok: false, error: "Esta proposta já foi decidida ou passou de 24 horas. Peça de novo." };
  }
  let erro: string | null;
  try {
    erro = await executarAcao(await createClient(), acao.tipo as TipoAcao, acao.dados);
  } catch (e) {
    console.error("[assistente] executar", id, e);
    erro = "Erro inesperado. Confira na tela do registro antes de tentar de novo.";
  }
  const { error } = await createAdminClient()
    .from("assistente_acoes")
    .update({ status: erro ? "falhou" : "executada", erro })
    .eq("tenant_id", acao.tenantId)
    .eq("id", id);
  if (error) console.error("[assistente] resultado", id, error);
  // Como nas telas: pagamento ou OS pronta podem ter posto notas na fila.
  if (!erro && (acao.tipo === "baixar_conta" || acao.tipo === "avancar_os")) faturarDepois(acao.tenantId);
  revalidatePath("/", "layout");
  return erro ? { ok: false, error: erro } : { ok: true, message: "Feito." };
}

export async function recusarAcao(id: string): Promise<ActionResult> {
  await decidir(id, "recusada");
  revalidatePath("/assistente");
  return { ok: true };
}
