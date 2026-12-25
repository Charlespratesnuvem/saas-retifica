"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEmpresa } from "@/lib/auth";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { createClient } from "@/lib/supabase/server";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import { STATUS_OS } from "@/lib/os";
import { apenasDigitos, limparDocumento } from "@/lib/validation/documentos";
import { novaOsSchema, type NovaOsInput } from "@/lib/validation/os";
import type { TipoCliente } from "@/lib/validation/clientes";
import { autorizacaoSchema, type AutorizacaoInput } from "@/lib/validation/quadro";

const PAPEIS_OS = ["owner", "admin", "atendente", "tecnico"] as const;

function caminhosOs(id: string) {
  revalidatePath("/producao", "layout");
  revalidatePath("/os");
  revalidatePath(`/os/${id}`);
}

export type ClienteBusca = { id: string; nome: string; cpf_cnpj: string; tipo: TipoCliente };

/** Busca clientes ativos para o assistente de nova OS. */
export async function buscarClientes(q: string): Promise<ClienteBusca[]> {
  await requireEmpresa(PAPEIS_OS);
  const termo = String(q ?? "").replace(/[,()*%\\:"]/g, " ").trim().slice(0, 80);
  if (termo.length < 2) return [];
  const semAcento = termo.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const digitos = apenasDigitos(termo);
  const condicoes = [`busca.like.*${semAcento}*`];
  if (digitos.length >= 3) condicoes.push(`cpf_cnpj.like.*${digitos}*`, `whatsapp.like.*${digitos}*`);
  const doc = limparDocumento(termo);
  if (/[A-Z]/.test(doc) && /\d/.test(doc)) condicoes.push(`cpf_cnpj.like.*${doc}*`);

  const supabase = await createClient();
  const { data } = await supabase
    .from("clientes")
    .select("id, nome, cpf_cnpj, tipo")
    .eq("ativo", true)
    .or(condicoes.join(","))
    .order("nome")
    .limit(10);
  return data ?? [];
}

export type MotorBusca = { id: string; nome: string; km_atual: number | null };

export async function listarMotores(clienteId: string): Promise<MotorBusca[]> {
  await requireEmpresa(PAPEIS_OS);
  if (!z.uuid().safeParse(clienteId).success) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("motores")
    .select("id, descricao, numero_motor, placa, km_atual, modelos_motor(fabricante, modelo)")
    .eq("cliente_id", clienteId)
    .eq("ativo", true)
    .order("created_at", { ascending: false });
  return (data ?? []).map((m) => {
    const modelo = m.modelos_motor as unknown as { fabricante: string; modelo: string } | null;
    const base = modelo ? `${modelo.fabricante} ${modelo.modelo}` : (m.descricao ?? "Motor");
    const extra = [m.numero_motor && `nº ${m.numero_motor}`, m.placa].filter(Boolean).join(" · ");
    return { id: m.id, nome: extra ? `${base} (${extra})` : base, km_atual: m.km_atual };
  });
}

export async function criarOs(input: NovaOsInput, autorizacao?: AutorizacaoInput): Promise<ActionResult<{ id: string }>> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = novaOsSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;
  const autorizada = autorizacao === undefined ? null : autorizacaoSchema.safeParse(autorizacao);
  if (autorizada && !autorizada.success) return invalido(autorizada.error);
  const aut = autorizada?.data;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("abrir_os", {
    p_cliente_id: d.cliente_id,
    p_motor_id: d.motor_id,
    p_relato: d.relato_cliente ?? undefined,
    p_km: d.km_motor ?? undefined,
    p_previsao: d.previsao_entrega ?? undefined,
    p_numero_externo: d.numero_externo ?? undefined,
    ...(aut ? { p_entrada: "autorizada", p_itens: aut.itens, p_autorizado_por: aut.autorizado_por, p_canal: aut.canal } : {}),
  });
  if (error || !data) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath("/os");
  revalidatePath(`/clientes/${d.cliente_id}`);
  return { ok: true, message: aut ? undefined : "OS aberta. Faça a conferência e as fotos da recepção.", data: { id: data as string } };
}

const itemSchema = z.object({
  id: z.uuid(),
  os_id: z.uuid(),
  recebido: z.boolean().nullable(),
  estado: z.enum(["bom", "regular", "ruim"]).nullable(),
  observacao: z.string().trim().max(300).nullable(),
});

export async function conferirItem(input: z.input<typeof itemSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("os_checklist_itens")
    .update(
      { recebido: d.recebido, estado: d.recebido ? d.estado : null, observacao: d.observacao || null },
      { count: "exact" },
    )
    .eq("id", d.id)
    .eq("os_id", d.os_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "A conferência desta OS já foi encerrada." };

  revalidatePath(`/os/${d.os_id}`);
  return { ok: true };
}

const marcarTodosSchema = z.object({ os_id: z.uuid() });

/** Marca como recebidos (estado "bom") os itens ainda não conferidos. */
export async function marcarPendentesRecebidos(input: z.input<typeof marcarTodosSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = marcarTodosSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase
    .from("os_checklist_itens")
    .update({ recebido: true, estado: "bom" })
    .eq("os_id", parsed.data.os_id)
    .is("recebido", null);
  if (error) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath(`/os/${parsed.data.os_id}`);
  return { ok: true, message: "Itens pendentes marcados como recebidos." };
}

const ETAPAS_FOTO = [
  "recepcao",
  "desmontagem",
  "lavagem_quimica",
  "analise_dimensional",
  "usinagem",
  "montagem",
  "controle_qualidade",
  "expedicao",
] as const;
const TIPOS_FOTO: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const TAMANHO_MAXIMO_FOTO = 3 * 1024 * 1024;

export async function enviarFoto(formData: FormData): Promise<ActionResult> {
  const ctx = await requireEmpresa(PAPEIS_OS);
  const osId = String(formData.get("os_id") ?? "");
  const etapa = String(formData.get("etapa") ?? "recepcao");
  const legenda = String(formData.get("legenda") ?? "").trim().slice(0, 200);
  const arquivo = formData.get("arquivo");

  if (!z.uuid().safeParse(osId).success) return { ok: false, error: "OS inválida." };
  if (!(ETAPAS_FOTO as readonly string[]).includes(etapa)) return { ok: false, error: "Etapa inválida." };
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false, error: "Escolha uma foto." };
  const extensao = TIPOS_FOTO[arquivo.type];
  if (!extensao) return { ok: false, error: "Envie a foto em JPG, PNG ou WebP." };
  if (arquivo.size > TAMANHO_MAXIMO_FOTO) return { ok: false, error: "Foto muito grande (máximo 3 MB)." };

  const caminho = `${ctx.empresa.id}/os/${osId}/${randomUUID()}.${extensao}`;
  const supabase = await createClient();

  const { error: erroUpload } = await supabase.storage
    .from("os-fotos")
    .upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
  if (erroUpload) {
    console.error("[storage]", erroUpload);
    return { ok: false, error: "Não foi possível enviar a foto. Tente novamente." };
  }

  const { error } = await supabase
    .from("os_fotos")
    .insert({ os_id: osId, etapa, storage_path: caminho, legenda: legenda || null });
  if (error) {
    // Sem o registro, o arquivo ficaria órfão no bucket.
    await supabase.storage.from("os-fotos").remove([caminho]);
    return { ok: false, error: mensagemDeErro(error) };
  }

  revalidatePath(`/os/${osId}`);
  return { ok: true, message: "Foto enviada." };
}

const fotoSchema = z.object({ id: z.uuid(), os_id: z.uuid() });

export async function removerFoto(input: z.input<typeof fotoSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = fotoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("os_fotos")
    .delete()
    .eq("id", parsed.data.id)
    .eq("os_id", parsed.data.os_id)
    .select("storage_path");
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (!data?.length) return { ok: false, error: "Esta foto não pode mais ser removida." };

  await supabase.storage.from("os-fotos").remove(data.map((f) => f.storage_path));
  revalidatePath(`/os/${parsed.data.os_id}`);
  return { ok: true, message: "Foto removida." };
}

const portalSchema = z.object({ id: z.uuid(), os_id: z.uuid(), visivel: z.boolean() });

export async function definirFotoNoPortal(input: z.input<typeof portalSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = portalSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("os_fotos")
    .update({ visivel_portal: parsed.data.visivel }, { count: "exact" })
    .eq("id", parsed.data.id)
    .eq("os_id", parsed.data.os_id);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Foto não encontrada ou sem permissão." };

  revalidatePath(`/os/${parsed.data.os_id}`);
  return { ok: true, message: parsed.data.visivel ? "Foto liberada para o cliente." : "Foto ocultada do cliente." };
}

const avancarSchema = z.object({
  os_id: z.uuid(),
  para: z.enum(STATUS_OS),
  observacao: z.string().trim().max(500).optional(),
});

export async function avancarOs(input: z.input<typeof avancarSchema>): Promise<ActionResult> {
  const ctx = await requireEmpresa();
  const parsed = avancarSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("avancar_os", {
    p_os_id: parsed.data.os_id,
    p_para: parsed.data.para,
    p_observacao: parsed.data.observacao || undefined,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  if (parsed.data.para === "pronta" || parsed.data.para === "entregue") faturarDepois(ctx.empresa.id);
  caminhosOs(parsed.data.os_id);
  return { ok: true, message: parsed.data.para === "cancelada" ? "OS cancelada." : "Situação da OS atualizada." };
}

const dadosSchema = z.object({
  os_id: z.uuid(),
  relato_cliente: z.string().trim().max(2000),
  previsao_entrega: z.union([z.literal(""), z.iso.date({ error: "Data inválida" })]),
  numero_externo: z.string().trim().max(20, { error: "Máximo de 20 caracteres" }).optional(),
});

export async function atualizarDadosOs(input: z.input<typeof dadosSchema>): Promise<ActionResult> {
  await requireEmpresa(PAPEIS_OS);
  const parsed = dadosSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);
  const d = parsed.data;

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("ordens_servico")
    .update(
      {
        relato_cliente: d.relato_cliente || null,
        previsao_entrega: d.previsao_entrega || null,
        ...(d.numero_externo === undefined ? {} : { numero_externo: d.numero_externo || null }),
      },
      { count: "exact" },
    )
    .eq("id", d.os_id);
  if (error?.code === "23505") {
    return { ok: false, error: "Já existe uma OS com este número do Master Key.", fieldErrors: { numero_externo: ["Número já usado"] } };
  }
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Esta OS não pode mais ser alterada." };

  caminhosOs(d.os_id);
  return { ok: true, message: "Dados da OS salvos." };
}
