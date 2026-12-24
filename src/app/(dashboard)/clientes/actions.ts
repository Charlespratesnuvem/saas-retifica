"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { apenasDigitos, limparDocumento } from "@/lib/validation/documentos";
import {
  clienteSchema,
  contatoSchema,
  motorSchema,
  type ClienteInput,
  type ContatoInput,
  type MotorInput,
} from "@/lib/validation/clientes";
import { PAPEIS_CADASTRO } from "./permissoes";

function linhaCliente(d: z.output<typeof clienteSchema>) {
  return {
    tipo: d.tipo,
    nome: d.nome,
    razao_social: d.tipo === "pf" ? null : (d.razao_social ?? null),
    cpf_cnpj: limparDocumento(d.cpf_cnpj),
    // Pessoa física só tem inscrição estadual se for contribuinte (ex.: produtor rural).
    ie: d.tipo === "pf" && d.indicador_ie !== "1" ? null : (d.ie ?? null),
    indicador_ie: Number(d.indicador_ie),
    im: d.im ?? null,
    email: d.email ?? null,
    telefone: d.telefone ?? null,
    whatsapp: d.whatsapp ? apenasDigitos(d.whatsapp) : null,
    cep: d.cep ? apenasDigitos(d.cep) : null,
    logradouro: d.logradouro ?? null,
    numero: d.numero ?? null,
    complemento: d.complemento ?? null,
    bairro: d.bairro ?? null,
    cidade: d.cidade ?? null,
    uf: d.uf ? d.uf.toUpperCase() : null,
    codigo_ibge: d.codigo_ibge ?? null,
    observacoes: d.observacoes ?? null,
  };
}

function erroDocumentoRepetido(error: { code?: string }): ActionResult<never> | null {
  if (error.code !== "23505") return null;
  return {
    ok: false,
    error: "Já existe um cliente com este documento.",
    fieldErrors: { cpf_cnpj: ["Documento já cadastrado"] },
  };
}

export async function criarCliente(input: ClienteInput, leadId?: string): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_CADASTRO);
  if (leadId !== undefined && !z.uuid().safeParse(leadId).success) return { ok: false, error: "Lead inválido." };
  const parsed = clienteSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clientes")
    .insert(linhaCliente(parsed.data))
    .select("id")
    .single();

  if (error) return erroDocumentoRepetido(error) ?? { ok: false, error: mensagemDeErro(error) };

  if (leadId) {
    const { error: erroLead } = await supabase.rpc("vincular_lead_cliente", { p_lead_id: leadId, p_cliente_id: data.id });
    if (erroLead) console.error("[lead]", erroLead);
    revalidatePath("/vendas");
    revalidatePath(`/vendas/leads/${leadId}`);
  }

  revalidatePath("/clientes");
  return {
    ok: true,
    message: leadId ? "Cliente cadastrado e ligado ao lead. Cadastre o motor e abra a OS." : "Cliente cadastrado.",
    data: { id: data.id },
  };
}

export async function atualizarCliente(id: string, input: ClienteInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CADASTRO);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Cliente inválido." };
  const parsed = clienteSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("clientes")
    .update(linhaCliente(parsed.data), { count: "exact" })
    .eq("id", id);

  if (error) return erroDocumentoRepetido(error) ?? { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Cliente não encontrado ou sem permissão." };

  revalidatePath("/clientes");
  revalidatePath(`/clientes/${id}`);
  return { ok: true, message: "Dados do cliente salvos." };
}

const ativoSchema = z.object({ id: z.uuid(), ativo: z.boolean() });

export async function definirClienteAtivo(input: z.input<typeof ativoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CADASTRO);
  const parsed = ativoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("clientes")
    .update({ ativo: parsed.data.ativo }, { count: "exact" })
    .eq("id", parsed.data.id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Cliente não encontrado ou sem permissão." };

  revalidatePath("/clientes");
  revalidatePath(`/clientes/${parsed.data.id}`);
  return { ok: true, message: parsed.data.ativo ? "Cliente reativado." : "Cliente desativado." };
}

export async function adicionarContato(input: ContatoInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CADASTRO);
  const parsed = contatoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("cliente_contatos").insert({
    cliente_id: d.cliente_id,
    nome: d.nome,
    cargo: d.cargo ?? null,
    telefone: d.telefone ?? null,
    email: d.email ?? null,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath(`/clientes/${d.cliente_id}`);
  return { ok: true, message: "Contato adicionado." };
}

const removerContatoSchema = z.object({ id: z.uuid(), cliente_id: z.uuid() });

export async function removerContato(input: z.input<typeof removerContatoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CADASTRO);
  const parsed = removerContatoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("cliente_contatos")
    .delete({ count: "exact" })
    .eq("id", parsed.data.id)
    .eq("cliente_id", parsed.data.cliente_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Contato não encontrado ou sem permissão." };

  revalidatePath(`/clientes/${parsed.data.cliente_id}`);
  return { ok: true, message: "Contato removido." };
}

function linhaMotor(d: z.output<typeof motorSchema>) {
  return {
    modelo_motor_id: d.modelo_motor_id ?? null,
    descricao: d.descricao ?? null,
    numero_motor: d.numero_motor ?? null,
    numero_serie: d.numero_serie ?? null,
    aplicacao: d.aplicacao ?? null,
    placa: d.placa ?? null,
    km_atual: d.km_atual ?? null,
    observacoes: d.observacoes ?? null,
  };
}

export async function criarMotor(input: MotorInput): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_CADASTRO);
  const parsed = motorSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("motores")
    .insert({ cliente_id: parsed.data.cliente_id, ...linhaMotor(parsed.data) })
    .select("id")
    .single();
  if (error) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath(`/clientes/${parsed.data.cliente_id}`);
  return { ok: true, message: "Motor cadastrado.", data: { id: data.id } };
}

export async function atualizarMotor(id: string, input: MotorInput): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_CADASTRO);
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Motor inválido." };
  const parsed = motorSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("motores")
    .update(linhaMotor(parsed.data), { count: "exact" })
    .eq("id", id)
    .eq("cliente_id", parsed.data.cliente_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Motor não encontrado ou sem permissão." };

  revalidatePath(`/clientes/${parsed.data.cliente_id}`);
  return { ok: true, message: "Motor atualizado." };
}
