"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { caminhoSeguro, invalido, type ActionResult } from "@/lib/actions";
import {
  cadastroSchema,
  loginSchema,
  recuperarSenhaSchema,
  redefinirSenhaSchema,
  type CadastroInput,
  type LoginInput,
  type RecuperarSenhaInput,
  type RedefinirSenhaInput,
} from "@/lib/validation/schemas";

export async function entrar(input: LoginInput): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.senha,
  });

  if (error) {
    if (error.code === "email_not_confirmed") {
      return { ok: false, error: "Confirme seu e-mail antes de entrar. Veja sua caixa de entrada." };
    }
    return { ok: false, error: "E-mail ou senha incorretos." };
  }

  redirect(caminhoSeguro(parsed.data.next));
}

export async function cadastrar(input: CadastroInput): Promise<ActionResult> {
  const parsed = cadastroSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const next = caminhoSeguro(parsed.data.next, "/onboarding");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.senha,
    options: {
      data: { nome: parsed.data.nome },
      emailRedirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/confirmar?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    if (error.code === "user_already_exists") {
      return { ok: false, error: "Este e-mail já tem cadastro. Entre ou recupere a senha." };
    }
    if (error.code === "weak_password") {
      return { ok: false, error: "Senha fraca. Use pelo menos 8 caracteres com letras e números." };
    }
    console.error("[cadastro]", error);
    return { ok: false, error: "Não foi possível concluir o cadastro. Tente novamente." };
  }

  // Com confirmação de e-mail ligada, ainda não há sessão.
  if (!data.session) {
    return { ok: true, message: "Enviamos um link de confirmação para o seu e-mail." };
  }

  redirect(next);
}

export async function recuperarSenha(input: RecuperarSenhaInput): Promise<ActionResult> {
  const parsed = recuperarSenhaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/confirmar?next=/redefinir-senha`,
  });
  if (error) console.error("[recuperar-senha]", error);

  // Mesma resposta exista ou não a conta, para não revelar e-mails cadastrados.
  return {
    ok: true,
    message: "Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha.",
  };
}

export async function redefinirSenha(input: RedefinirSenhaInput): Promise<ActionResult> {
  const parsed = redefinirSenhaSchema.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.senha });
  if (error) {
    if (error.code === "same_password") {
      return { ok: false, error: "A nova senha precisa ser diferente da atual." };
    }
    return { ok: false, error: "O link expirou. Peça uma nova recuperação de senha." };
  }

  redirect("/painel");
}

export async function sair() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
