import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Papel } from "@/lib/validation/schemas";

export type Empresa = { id: string; nome_fantasia: string };

export type Contexto = {
  userId: string;
  email: string;
  nome: string;
  empresa: Empresa | null;
  papel: Papel | null;
  empresas: (Empresa & { papel: Papel })[];
};

/**
 * Camada de acesso a dados da sessão. Lê o usuário logado, o perfil e os
 * vínculos. Memorizada por requisição com React.cache.
 */
export const getContexto = cache(async (): Promise<Contexto | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;

  const userId = claims.sub;

  const [{ data: perfil }, { data: vinculos }] = await Promise.all([
    supabase.from("profiles").select("nome, active_tenant_id").eq("id", userId).maybeSingle(),
    supabase
      .from("memberships")
      .select("role, tenants!inner(id, nome_fantasia, status)")
      .eq("user_id", userId)
      .eq("ativo", true),
  ]);

  const empresas = (vinculos ?? [])
    .map((v) => {
      const t = v.tenants as unknown as { id: string; nome_fantasia: string; status: string };
      return t.status === "cancelado"
        ? null
        : { id: t.id, nome_fantasia: t.nome_fantasia, papel: v.role as Papel };
    })
    .filter((e): e is Empresa & { papel: Papel } => e !== null)
    .sort((a, b) => a.nome_fantasia.localeCompare(b.nome_fantasia, "pt-BR"));

  const ativa = empresas.find((e) => e.id === perfil?.active_tenant_id) ?? null;

  return {
    userId,
    email: typeof claims.email === "string" ? claims.email : "",
    nome: perfil?.nome ?? "",
    empresa: ativa ? { id: ativa.id, nome_fantasia: ativa.nome_fantasia } : null,
    papel: ativa?.papel ?? null,
    empresas,
  };
});

/** Exige usuário logado. */
export async function requireUsuario() {
  const ctx = await getContexto();
  if (!ctx) redirect("/login");
  return ctx;
}

/**
 * Exige usuário logado com empresa ativa. Sem empresa ativa, manda para o
 * onboarding (ou para a escolha de empresa, se houver vínculos).
 */
export async function requireEmpresa(papeis?: readonly Papel[]) {
  const ctx = await requireUsuario();
  if (!ctx.empresa || !ctx.papel) {
    redirect(ctx.empresas.length > 0 ? "/selecionar-empresa" : "/onboarding");
  }
  if (papeis && !papeis.includes(ctx.papel)) {
    redirect("/painel?erro=sem-permissao");
  }
  return ctx as Contexto & { empresa: Empresa; papel: Papel };
}

export function podeGerenciarUsuarios(papel: Papel | null) {
  return papel === "owner" || papel === "admin";
}
