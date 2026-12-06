"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { mensagemDeErro, type ActionResult } from "@/lib/actions";
import { uuidSchema } from "@/lib/validation/schemas";

export async function trocarEmpresa(tenantId: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(tenantId);
  if (!parsed.success) return { ok: false, error: "Empresa inválida." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("trocar_empresa", { p_tenant_id: parsed.data });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  redirect("/painel");
}

/** Versão para <form action>: recebe o id no FormData e ignora o resultado. */
export async function escolherEmpresa(formData: FormData): Promise<void> {
  await trocarEmpresa(String(formData.get("tenantId") ?? ""));
}
