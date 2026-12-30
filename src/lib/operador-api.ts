import "server-only";
import { NextResponse } from "next/server";
import { getContexto, type Contexto, type Empresa } from "@/lib/auth";
import type { Papel } from "@/lib/validation/schemas";

const PAPEIS: readonly Papel[] = ["owner", "admin", "atendente", "tecnico"];

export const erroJson = (status: number, erro: string) => NextResponse.json({ ok: false, erro }, { status });

/**
 * Sessão das rotas do app. `dono` é de quem é o lançamento guardado no
 * aparelho: nunca grava em nome de outra pessoa ou em outra empresa.
 */
export async function sessaoOperador(
  dono?: { user_id: string; empresa_id: string },
): Promise<{ ctx: Contexto & { empresa: Empresa; papel: Papel } } | { erro: NextResponse }> {
  const ctx = await getContexto();
  if (!ctx) return { erro: erroJson(401, "Entre de novo para continuar.") };
  if (!ctx.empresa || !ctx.papel || !PAPEIS.includes(ctx.papel)) return { erro: erroJson(403, "Seu papel não permite usar o app da produção.") };
  if (dono && (dono.user_id !== ctx.userId || dono.empresa_id !== ctx.empresa.id)) {
    return { erro: erroJson(409, "Este lançamento é de outra pessoa ou de outra empresa.") };
  }
  return { ctx: ctx as Contexto & { empresa: Empresa; papel: Papel } };
}
