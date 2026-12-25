"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { ETAPAS } from "@/lib/os";

const PAPEIS = ["owner", "admin", "atendente", "tecnico"] as const;

const moverSchema = z.object({
  os_id: z.uuid(),
  etapa: z.enum(ETAPAS),
  observacao: z.string().trim().max(300).optional(),
});

export async function moverEtapa(input: z.input<typeof moverSchema>): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS);
  const parsed = moverSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("mover_etapa", {
    p_os_id: parsed.data.os_id,
    p_etapa: parsed.data.etapa,
    p_observacao: parsed.data.observacao || undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (parsed.data.etapa === "expedicao") faturarDepois(ctx.empresa.id);
  revalidatePath("/producao");
  revalidatePath(`/os/${parsed.data.os_id}`);
  return { ok: true };
}

export async function assumirEtapa(osId: string): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  if (!z.uuid().safeParse(osId).success) return { ok: false, error: "OS inválida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assumir_etapa", { p_os_id: osId });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/producao");
  revalidatePath(`/os/${osId}`);
  return { ok: true, message: "Etapa assumida." };
}
