"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { mensagemDeErro, type ActionResult } from "@/lib/actions";

const tokenSchema = z.string().regex(/^[0-9a-f]{64}$/);

export async function aceitarConvite(token: string): Promise<ActionResult> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return { ok: false, error: "Convite inválido." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("aceitar_convite", { p_token: parsed.data });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  redirect("/painel");
}
