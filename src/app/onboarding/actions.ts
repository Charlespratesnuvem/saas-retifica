"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { empresaSchema, type EmpresaInput } from "@/lib/validation/schemas";

export async function criarEmpresa(input: EmpresaInput): Promise<ActionResult> {
  const parsed = empresaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("criar_empresa", {
    p_nome_fantasia: parsed.data.nome_fantasia,
    p_razao_social: parsed.data.razao_social ?? null,
    p_cnpj: parsed.data.cnpj ?? null,
    p_telefone: parsed.data.telefone ?? null,
    p_email: parsed.data.email ?? null,
  });

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        error: "Já existe uma retífica com este CNPJ. Peça um convite ao responsável.",
        fieldErrors: { cnpj: ["CNPJ já cadastrado"] },
      };
    }
    return { ok: false, error: mensagemDeErro(error) };
  }

  redirect("/painel");
}
