"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { mensagemDeErro, type ActionResult } from "@/lib/actions";
import { requireUsuario } from "@/lib/auth";
import { autorizar, lerPedido, retorno } from "@/lib/mcp/oauth";

/** Resposta da tela de autorização. O pedido é conferido de novo: veio do navegador. */
export async function responderPedido(bruto: Record<string, string>, dados: FormData): Promise<ActionResult> {
  const ctx = await requireUsuario();
  const lido = await lerPedido(bruto);
  if ("erro" in lido) return { ok: false, error: lido.erro };
  if (dados.get("decisao") !== "autorizar") redirect(retorno(lido.pedido, { error: "access_denied" }));

  const empresa = z.uuid().safeParse(dados.get("empresa"));
  if (!empresa.success) return { ok: false, error: "Escolha a empresa" };
  const r = await autorizar({ tenantId: empresa.data, userId: ctx.userId, ...lido });
  if ("error" in r) return { ok: false, error: mensagemDeErro(r.error) };
  redirect(r.url);
}
