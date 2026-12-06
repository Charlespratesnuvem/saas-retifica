import { NextResponse } from "next/server";
import { getContexto } from "@/lib/auth";
import { carregarAnalise } from "@/lib/analise";
import { gerarPdfAnalise } from "@/lib/pdf/analise-pdf";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/schemas";

export async function GET(_req: Request, ctx: RouteContext<"/os/[id]/analise/pdf">) {
  const { id } = await ctx.params;
  if (!uuidSchema.safeParse(id).success) return new NextResponse("Não encontrado", { status: 404 });

  const sessao = await getContexto();
  if (!sessao?.empresa) return new NextResponse("Não autorizado", { status: 401 });

  const supabase = await createClient();
  const dados = await carregarAnalise(supabase, id);
  if (!dados?.analise) return new NextResponse("Análise não encontrada", { status: 404 });

  const { data: empresa } = await supabase
    .from("tenants")
    .select("nome_fantasia, razao_social, cnpj, telefone, email, cidade, uf")
    .eq("id", sessao.empresa.id)
    .single();
  if (!empresa) return new NextResponse("Empresa não encontrada", { status: 404 });

  const pdf = await gerarPdfAnalise(dados, empresa);
  const nome = `analise-dimensional-e-diagnostico-os-${String(dados.os.numero).padStart(5, "0")}.pdf`;
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nome}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
