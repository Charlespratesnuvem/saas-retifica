"use server";

import { revalidatePath } from "next/cache";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { enviarEmail, escaparHtml } from "@/lib/email";
import { invalido, mensagemDeErro, type ActionResult } from "@/lib/actions";
import {
  alterarPapelSchema,
  conviteSchema,
  membroAtivoSchema,
  PAPEL_LABEL,
  uuidSchema,
  type ConviteInput,
} from "@/lib/validation/schemas";

const CAMINHO = "/configuracoes/usuarios";

export async function convidarUsuario(input: ConviteInput): Promise<ActionResult> {
  const ctx = await requireEmpresa(["owner", "admin"]);
  const parsed = conviteSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { data: token, error } = await supabase.rpc("criar_convite", {
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  });
  if (error || typeof token !== "string") return { ok: false, error: mensagemDeErro(error) };

  const link = `${publicEnv().NEXT_PUBLIC_APP_URL}/convite/${token}`;
  const empresa = ctx.empresa.nome_fantasia;
  const papel = PAPEL_LABEL[parsed.data.role];
  const quem = ctx.nome || ctx.email;

  const envio = await enviarEmail({
    para: parsed.data.email,
    assunto: `Convite para acessar ${empresa}`,
    texto: `${quem} convidou você para acessar ${empresa} como ${papel}.\n\nAceite pelo link (válido por 7 dias):\n${link}`,
    html: `<p>${escaparHtml(quem)} convidou você para acessar <strong>${escaparHtml(empresa)}</strong> como ${escaparHtml(papel)}.</p><p><a href="${link}">Aceitar convite</a></p><p>O link vale por 7 dias.</p>`,
  });

  revalidatePath(CAMINHO);
  if (!envio.ok) {
    return { ok: false, error: "Convite criado, mas o e-mail não foi enviado. Tente reenviar em instantes." };
  }
  return { ok: true, message: `Convite enviado para ${parsed.data.email}.` };
}

export async function alterarPapel(input: { membershipId: string; role: string }): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  const parsed = alterarPapelSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("alterar_papel", {
    p_membership_id: parsed.data.membershipId,
    p_role: parsed.data.role,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath(CAMINHO);
  return { ok: true, message: "Papel atualizado." };
}

export async function definirMembroAtivo(input: { membershipId: string; ativo: boolean }): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  const parsed = membroAtivoSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.rpc("definir_membro_ativo", {
    p_membership_id: parsed.data.membershipId,
    p_ativo: parsed.data.ativo,
  });
  if (error) return { ok: false, error: mensagemDeErro(error) };

  revalidatePath(CAMINHO);
  return { ok: true, message: parsed.data.ativo ? "Usuário reativado." : "Usuário desativado." };
}

export async function revogarConvite(conviteId: string): Promise<ActionResult> {
  await requireEmpresa(["owner", "admin"]);
  const parsed = uuidSchema.safeParse(conviteId);
  if (!parsed.success) return { ok: false, error: "Convite inválido." };

  const supabase = await createClient();
  const { error, count } = await supabase
    .from("convites")
    .delete({ count: "exact" })
    .eq("id", parsed.data);
  if (error) return { ok: false, error: mensagemDeErro(error) };
  if (count === 0) return { ok: false, error: "Convite não encontrado." };

  revalidatePath(CAMINHO);
  return { ok: true, message: "Convite cancelado." };
}
