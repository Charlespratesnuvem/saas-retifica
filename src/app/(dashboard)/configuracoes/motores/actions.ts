"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { modeloMotorSchema, type ModeloMotorInput } from "@/lib/validation/clientes";

const PAPEIS_CATALOGO = ["owner", "admin", "tecnico"] as const;

function linha(d: z.output<typeof modeloMotorSchema>) {
  return {
    fabricante: d.fabricante,
    modelo: d.modelo,
    cilindros: d.cilindros ?? null,
    combustivel: d.combustivel ?? null,
    cilindrada_cc: d.cilindrada_cc ?? null,
    observacoes: d.observacoes ?? null,
  };
}

const ERRO_REPETIDO: ActionResult<never> = {
  ok: false,
  error: "Já existe um modelo com esse fabricante e nome.",
  fieldErrors: { modelo: ["Modelo já cadastrado"] },
};

export async function salvarModeloMotor(id: string | null, input: ModeloMotorInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CATALOGO);
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: "Modelo inválido." };
  const parsed = modeloMotorSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  if (id === null) {
    const { error } = await supabase.from("modelos_motor").insert(linha(parsed.data));
    if (error) return error.code === "23505" ? ERRO_REPETIDO : { ok: false, error: mensagemDeErro(error) };
  } else {
    const { error, count } = await supabase
      .from("modelos_motor")
      .update(linha(parsed.data), { count: "exact" })
      .eq("id", id);
    if (error) return error.code === "23505" ? ERRO_REPETIDO : { ok: false, error: mensagemDeErro(error) };
    if (count === 0) return { ok: false, error: "Modelo não encontrado ou sem permissão." };
  }

  revalidatePath("/configuracoes/motores");
  return { ok: true, message: id === null ? "Modelo cadastrado." : "Modelo atualizado." };
}

const ativoSchema = z.object({ id: z.uuid(), ativo: z.boolean() });

export async function definirModeloAtivo(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CATALOGO);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("modelos_motor")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Modelo não encontrado ou sem permissão." };

  revalidatePath("/configuracoes/motores");
  return { ok: true, message: parsed.data.ativo ? "Modelo reativado." : "Modelo desativado." };
}
