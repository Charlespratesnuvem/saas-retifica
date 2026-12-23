"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { apenasDigitos, limparDocumento } from "@/lib/validation/documentos";
import { empresaCompletaSchema, type EmpresaCompletaInput } from "@/lib/validation/schemas";

export async function atualizarEmpresa(input: EmpresaCompletaInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(["owner", "admin"]);
  const parsed = empresaCompletaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const d = parsed.data;
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("tenants")
    .update(
      {
        nome_fantasia: d.nome_fantasia,
        razao_social: d.razao_social ?? null,
        cnpj: d.cnpj ? limparDocumento(d.cnpj) : null,
        telefone: d.telefone ?? null,
        email: d.email ?? null,
        cep: d.cep ? apenasDigitos(d.cep) : null,
        logradouro: d.logradouro ?? null,
        numero: d.numero ?? null,
        complemento: d.complemento ?? null,
        bairro: d.bairro ?? null,
        cidade: d.cidade ?? null,
        uf: d.uf ? d.uf.toUpperCase() : null,
        codigo_ibge: d.codigo_ibge ?? null,
      },
      { count: "exact" },
    )
    .eq("id", ctx.empresa.id);

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "Este CNPJ já está em uso.", fieldErrors: { cnpj: ["CNPJ já cadastrado"] } };
    }
    return { ok: false, error: mensagemDeErro(error) };
  }
  if (count === 0) return { ok: false, error: "Você não tem permissão para alterar esta empresa." };

  revalidatePath("/", "layout");
  return { ok: true, message: "Dados da empresa salvos." };
}
