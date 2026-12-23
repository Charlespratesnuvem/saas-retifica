import { NextResponse } from "next/server";
import { z } from "zod";
import { sha256 } from "@/lib/cripto";
import { provedorPorId } from "@/lib/fiscal";
import { atualizarNota, sincronizarRecebidas } from "@/lib/fiscal/servico";
import { ErroFiscal } from "@/lib/fiscal/tipos";
import { createAdminClient } from "@/lib/supabase/admin";

const TAMANHO_MAXIMO = 512 * 1024;

/**
 * Avisos do serviço de emissão. O token identifica a empresa; o corpo só diz
 * qual nota mudou. A situação é sempre consultada no serviço, então um aviso
 * repetido, atrasado ou forjado não muda nada por conta própria.
 */
export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.trim() ?? "";
  if (token.length < 32 || token.length > 255) {
    return NextResponse.json({ ok: false, erro: "Token ausente ou inválido" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: cred, error } = await admin
    .from("fiscal_credenciais")
    .select("tenant_id")
    .eq("webhook_token_hash", sha256(token))
    .maybeSingle();
  if (error) {
    console.error("[webhook fiscal]", error);
    return NextResponse.json({ ok: false, erro: "Erro ao conferir o token" }, { status: 500 });
  }
  if (!cred) return NextResponse.json({ ok: false, erro: "Token inválido" }, { status: 401 });

  const texto = await request.text();
  if (texto.length > TAMANHO_MAXIMO) return NextResponse.json({ ok: false, erro: "Corpo grande demais" }, { status: 413 });
  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return NextResponse.json({ ok: false, erro: "Corpo deve ser JSON" }, { status: 400 });
  }

  const { data: cfg } = await admin.from("fiscal_config").select("provedor").eq("tenant_id", cred.tenant_id).single();
  const aviso = cfg?.provedor ? provedorPorId(cfg.provedor).lerAviso(corpo) : null;
  if (!aviso) return NextResponse.json({ ok: true, resultado: "ignorado" });

  try {
    if (aviso.recebida) await sincronizarRecebidas(cred.tenant_id);
    else if (z.uuid().safeParse(aviso.referencia).success) await atualizarNota(cred.tenant_id, aviso.referencia!);
    return NextResponse.json({ ok: true });
  } catch (e) {
    // Nota de outro sistema na mesma conta: nada a fazer.
    if (e instanceof ErroFiscal && e.status === 404) return NextResponse.json({ ok: true, resultado: "ignorado" });
    console.error("[webhook fiscal]", e instanceof ErroFiscal ? e.message : e);
    // Erro 5xx faz o serviço avisar de novo mais tarde.
    return NextResponse.json({ ok: false, erro: "Tente de novo" }, { status: 503 });
  }
}
