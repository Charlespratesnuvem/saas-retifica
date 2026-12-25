import { NextResponse } from "next/server";
import { erroJson, sessaoOperador } from "@/lib/operador-api";
import { createClient } from "@/lib/supabase/server";
import { fotoLancamentoSchema } from "@/lib/validation/operador";

const MAXIMO = 3 * 1024 * 1024;

/** Foto de um lançamento do app, já comprimida em JPEG no aparelho. */
export async function POST(request: Request) {
  const origem = request.headers.get("origin");
  if (origem && new URL(origem).host !== (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) {
    return erroJson(403, "Origem não permitida.");
  }
  const form = await request.formData().catch(() => null);
  const parsed = fotoLancamentoSchema.safeParse(form ? Object.fromEntries([...form].filter(([k]) => k !== "arquivo")) : null);
  const arquivo = form?.get("arquivo");
  if (!parsed.success || !(arquivo instanceof File) || arquivo.type !== "image/jpeg" || !arquivo.size || arquivo.size > MAXIMO) {
    return erroJson(422, "Foto inválida.");
  }
  const d = parsed.data;
  const s = await sessaoOperador(d);
  if ("erro" in s) return s.erro;

  const supabase = await createClient();
  // A foto só existe junto de um lançamento desta pessoa.
  const { data: lancamento } = await supabase
    .from("os_lancamentos")
    .select("id")
    .eq("tenant_id", s.ctx.empresa.id)
    .eq("id", d.id)
    .eq("os_id", d.os_id)
    .eq("user_id", s.ctx.userId)
    .maybeSingle();
  if (!lancamento) return erroJson(422, "Lançamento da foto não encontrado.");

  const caminho = `${s.ctx.empresa.id}/os/${d.os_id}/${d.id}.jpg`;
  const { error: upload } = await supabase.storage.from("os-fotos").upload(caminho, arquivo, { contentType: "image/jpeg", upsert: false });
  // Já enviada antes, sem o aparelho receber a confirmação: segue para o registro.
  const repetida = upload && ("statusCode" in upload ? String(upload.statusCode) === "409" : false);
  if (upload && !repetida) {
    console.error("[operador] foto", upload);
    return erroJson(500, "Não foi possível enviar a foto.");
  }
  // O caminho é único: repetir o envio não duplica a foto.
  const { error } = await supabase.from("os_fotos").insert({ os_id: d.os_id, etapa: d.etapa, storage_path: caminho });
  if (error && error.code !== "23505") {
    await supabase.storage.from("os-fotos").remove([caminho]);
    if (error.code === "42501") return erroJson(422, "A OS já foi entregue ou cancelada, e a foto não entrou.");
    console.error("[operador] foto", error);
    return erroJson(500, "Não foi possível registrar a foto.");
  }
  return NextResponse.json({ ok: true });
}
