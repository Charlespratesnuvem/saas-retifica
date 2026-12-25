import "server-only";
import { NextResponse } from "next/server";
import { sha256 } from "@/lib/cripto";
import { faturarDepois } from "@/lib/fiscal/faturamento";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ProvedorCobranca } from "./tipos";

const TAMANHO_MAXIMO = 256 * 1024;

/**
 * Recebe o aviso de um serviço de cobrança. O token do cabeçalho identifica a
 * conexão e a empresa; nada do corpo escolhe a empresa. Responde 200 assim que
 * o aviso está gravado, inclusive repetido ou com falha no processamento.
 */
export async function receberAviso(provedor: ProvedorCobranca, request: Request) {
  const token = request.headers.get(provedor.cabecalhoToken)?.trim() ?? "";
  if (token.length < 32 || token.length > 255) {
    return NextResponse.json({ ok: false, erro: "Token ausente ou inválido" }, { status: 401 });
  }

  const texto = await request.text();
  if (texto.length > TAMANHO_MAXIMO) return NextResponse.json({ ok: false, erro: "Corpo grande demais" }, { status: 413 });
  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return NextResponse.json({ ok: false, erro: "Corpo deve ser JSON" }, { status: 400 });
  }
  const aviso = provedor.lerAviso(corpo);
  if (!aviso) return NextResponse.json({ ok: false, erro: "Aviso em formato desconhecido" }, { status: 422 });

  const { data, error } = await createAdminClient().rpc("receber_evento_cobranca", {
    p_provedor: provedor.id,
    p_token_hash: sha256(token),
    p_evento_id: aviso.eventoId,
    p_tipo: aviso.tipo,
    p_status: aviso.situacao,
    p_referencia: aviso.referencia ?? null,
    p_dados: aviso.dados,
    p_forcar: aviso.forcar,
    p_payload: corpo,
  });
  if (error) {
    if (error.code === "42501") return NextResponse.json({ ok: false, erro: "Token inválido" }, { status: 401 });
    console.error(`[webhook ${provedor.id}]`, error);
    return NextResponse.json({ ok: false, erro: "Erro ao gravar o aviso" }, { status: 500 });
  }
  if (data === "erro") console.error(`[webhook ${provedor.id}] aviso guardado com erro`, aviso.eventoId, aviso.tipo);
  // Pagamento confirmado pode liberar as notas da OS.
  if (data === "processado" && (aviso.situacao === "confirmada" || aviso.situacao === "recebida")) faturarDepois();
  return NextResponse.json({ ok: true, resultado: data });
}
