import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { leadExternoSchema } from "@/lib/validation/vendas";

/**
 * Entrada de leads de fora (n8n, landing pages, Meta Lead Ads).
 * Autenticação: Authorization: Bearer <token do webhook da empresa>.
 * O token identifica a empresa; nada do corpo escolhe o tenant.
 */
export async function POST(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : new URL(request.url).searchParams.get("token") ?? "";
  if (!/^[0-9a-f]{48}$/.test(token)) {
    return NextResponse.json({ ok: false, erro: "Token ausente ou inválido" }, { status: 401 });
  }

  let corpo: unknown;
  try {
    const tipo = request.headers.get("content-type") ?? "";
    corpo = tipo.includes("application/x-www-form-urlencoded")
      ? Object.fromEntries(new URLSearchParams(await request.text()))
      : await request.json();
  } catch {
    return NextResponse.json({ ok: false, erro: "Corpo deve ser JSON" }, { status: 400 });
  }

  const parsed = leadExternoSchema.safeParse(corpo);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, erro: "Dados inválidos", campos: parsed.error.issues.map((i) => i.path.join(".")) },
      { status: 422 },
    );
  }
  const d = parsed.data;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || undefined;

  const { data, error } = await createAdminClient().rpc("receber_lead_webhook", {
    p_token: token,
    p_dados: { ...d, telefone: d.telefone ?? d.whatsapp, canal: d.canal ?? "site" },
    p_ip: ip,
  });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ ok: false, erro: "Token inválido" }, { status: 401 });
    console.error("[webhook leads]", error);
    return NextResponse.json({ ok: false, erro: "Erro ao gravar o lead" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, lead_id: data }, { status: 201 });
}
