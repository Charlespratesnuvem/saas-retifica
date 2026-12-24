import { NextResponse } from "next/server";
import { getContexto } from "@/lib/auth";
import { pdfDaNota } from "@/lib/fiscal/servico";
import { ErroFiscal } from "@/lib/fiscal/tipos";
import { podeVerFiscal } from "@/lib/notas";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/lib/validation/schemas";

export async function GET(req: Request, ctx: RouteContext<"/fiscal/[id]/arquivo">) {
  const { id } = await ctx.params;
  if (!uuidSchema.safeParse(id).success) return new NextResponse("Não encontrado", { status: 404 });
  const sessao = await getContexto();
  if (!sessao?.empresa || !podeVerFiscal(sessao.papel)) return new NextResponse("Não autorizado", { status: 401 });

  const supabase = await createClient();
  const { data: n } = await supabase.from("notas_fiscais").select("tipo, numero, chave, xml").eq("id", id).maybeSingle();
  if (!n) return new NextResponse("Nota não encontrada", { status: 404 });
  const nome = `${n.tipo}-${(n.chave ?? n.numero ?? id).toString().replace(/[^\w-]/g, "")}`;
  const cabecalhos = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

  if (new URL(req.url).searchParams.get("tipo") === "xml") {
    if (!n.xml) return new NextResponse("XML ainda não disponível", { status: 404 });
    return new NextResponse(n.xml, {
      headers: { ...cabecalhos, "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}.xml"` },
    });
  }
  try {
    const pdf = await pdfDaNota(sessao.empresa.id, id);
    return new NextResponse(pdf, {
      headers: { ...cabecalhos, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nome}.pdf"` },
    });
  } catch (e) {
    if (e instanceof ErroFiscal) return new NextResponse(e.message, { status: e.status === 404 ? 404 : 502 });
    throw e;
  }
}
