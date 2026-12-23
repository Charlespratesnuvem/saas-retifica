import { NextResponse } from "next/server";
import { getContexto } from "@/lib/auth";
import { pacoteDoMes } from "@/lib/fiscal/pacote";
import { podeCorrigirFiscal } from "@/lib/notas";
import { createClient } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const sessao = await getContexto();
  if (!sessao?.empresa || !podeCorrigirFiscal(sessao.papel)) return new NextResponse("Não autorizado", { status: 401 });
  const mes = new URL(req.url).searchParams.get("mes") ?? "";
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(mes)) return new NextResponse("Escolha o mês", { status: 400 });

  const zip = await pacoteDoMes(await createClient(), sessao.empresa.id, mes);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="notas-fiscais-${mes}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
