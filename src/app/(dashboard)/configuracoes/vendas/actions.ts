"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";

const PAPEIS = ["owner", "admin"] as const;

const motivoSchema = z.object({ nome: z.string().trim().min(2, { error: "Informe o motivo" }).max(80) });

export async function criarMotivo(input: z.input<typeof motivoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const parsed = motivoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { data: ultimo } = await supabase
    .from("motivos_perda")
    .select("ordem")
    .order("ordem", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { error } = await supabase.from("motivos_perda").insert({ nome: parsed.data.nome, ordem: (ultimo?.ordem ?? 0) + 1 });
  if (error) return { ok: false, error: error.code === "23505" ? "Esse motivo já existe." : mensagemDeErro(error) };
  revalidatePath("/configuracoes/vendas");
  return { ok: true, message: "Motivo incluído." };
}

const ativoSchema = z.object({ id: z.uuid(), ativo: z.boolean() });

export async function definirMotivoAtivo(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("motivos_perda")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Motivo não encontrado." };
  revalidatePath("/configuracoes/vendas");
  return { ok: true, message: parsed.data.ativo ? "Motivo reativado." : "Motivo desativado." };
}

export async function regenerarTokenWebhook(): Promise<ActionResult> {
  await requireEmpresa(PAPEIS);
  const supabase = await createClient();
  const { error } = await supabase.rpc("regenerar_token_webhook");
  if (error) return { ok: false, error: mensagemDeErro(error) };
  revalidatePath("/configuracoes/vendas");
  return { ok: true, message: "Novo token gerado. Atualize-o no n8n e nas integrações." };
}
