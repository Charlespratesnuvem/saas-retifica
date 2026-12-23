"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { servicoSchema, type ServicoInput } from "@/lib/validation/vendas";

const PAPEIS = ["owner", "admin"] as const;

const REPETIDO: ActionResult<never> = {
  ok: false,
  error: "Já existe um serviço com essa descrição ou código.",
  fieldErrors: { descricao: ["Serviço já cadastrado"] },
};

export async function salvarServico(id: string | null, input: ServicoInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: "Serviço inválido." };
  const parsed = servicoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const linha = {
    codigo: d.codigo ?? null,
    descricao: d.descricao,
    unidade: d.unidade,
    preco: d.preco,
    preco_oficina: d.preco_oficina,
    preco_frotista: d.preco_frotista,
    grupo_fiscal_id: d.grupo_fiscal_id,
  };

  const supabase = await createClient();
  if (id === null) {
    const { error } = await supabase.from("servicos").insert(linha);
    if (error) return error.code === "23505" ? REPETIDO : { ok: false, error: mensagemDeErro(error) };
  } else {
    const { error, count } = await supabase.from("servicos").update(linha, { count: "exact" }).eq("id", id);
    if (error) return error.code === "23505" ? REPETIDO : { ok: false, error: mensagemDeErro(error) };
    if (count === 0) return { ok: false, error: "Serviço não encontrado ou sem permissão." };
  }
  revalidatePath("/configuracoes/servicos");
  return { ok: true, message: id === null ? "Serviço cadastrado." : "Serviço atualizado." };
}

const ativoSchema = z.object({ id: z.uuid(), ativo: z.boolean() });

export async function definirServicoAtivo(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("servicos")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Serviço não encontrado ou sem permissão." };
  revalidatePath("/configuracoes/servicos");
  return { ok: true, message: parsed.data.ativo ? "Serviço reativado." : "Serviço desativado." };
}
