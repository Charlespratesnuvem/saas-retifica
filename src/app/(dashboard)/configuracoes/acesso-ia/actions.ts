"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { mensagemDeErro, type ActionResult } from "@/lib/actions";
import { requireEmpresa } from "@/lib/auth";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { createClient } from "@/lib/supabase/server";

export async function desconectarIa(id: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_ASSISTENTE);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Conexão inválida" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("ia_desconectar", { p_id: id });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/configuracoes/acesso-ia");
  return { ok: true, message: "Acesso cortado. Esta IA não consulta mais a empresa." };
}
