"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { quadroConfigSchema } from "@/lib/validation/quadro";

export async function salvarQuadro(f: FormData): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  const p = quadroConfigSchema.safeParse({
    usa_desmontagem: f.has("usa_desmontagem"),
    usa_montagem: f.has("usa_montagem"),
    usa_numero_externo: f.has("usa_numero_externo"),
    dias_contato: String(f.get("dias_contato") ?? ""),
    dias_decisao: f.get("dias_decisao"),
    servicos: f.getAll("servicos"),
  });
  if (!p.success) return invalido(p.error);
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("salvar_quadro_config", {
    p_usa_desmontagem: d.usa_desmontagem,
    p_usa_montagem: d.usa_montagem,
    p_usa_numero_externo: d.usa_numero_externo,
    p_dias_contato: d.dias_contato,
    p_dias_decisao: d.dias_decisao,
    p_servicos: d.servicos,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/configuracoes/quadro");
  revalidatePath("/producao", "layout");
  return { ok: true, message: "Quadro atualizado." };
}
