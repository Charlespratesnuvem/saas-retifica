import { z } from "zod";
import { getContexto } from "@/lib/auth";
import { PAPEIS_ASSISTENTE } from "@/lib/relatorio";
import { createClient } from "@/lib/supabase/server";
import { perguntar } from "@/lib/assistente/conversa";
import { ErroAssistente } from "@/lib/assistente/claude";
import type { EventoResposta } from "../eventos";

const entradaSchema = z.object({ conversa: z.uuid().nullable(), pergunta: z.string().trim().min(1).max(2000) });

/** Responde em linhas de JSON: andamento das consultas e, no fim, a conversa ou o erro. */
export async function POST(request: Request) {
  // Só a própria tela chama. JSON obriga o navegador a pedir licença a outros sites.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 415 });
  const ctx = await getContexto();
  if (!ctx?.empresa || !ctx.papel || !(PAPEIS_ASSISTENTE as readonly string[]).includes(ctx.papel)) return new Response(null, { status: 403 });
  const parsed = entradaSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 422 });
  const sb = await createClient();
  const contexto = { ...ctx, empresa: ctx.empresa };

  const codificador = new TextEncoder();
  const corpo = new ReadableStream<Uint8Array>({
    async start(controle) {
      // Se a pessoa fechar a tela, a resposta continua e fica gravada na conversa.
      const enviar = (e: EventoResposta) => {
        try {
          controle.enqueue(codificador.encode(`${JSON.stringify(e)}\n`));
        } catch {}
      };
      enviar({ tipo: "andamento", texto: "Pensando" });
      const vivo = setInterval(() => enviar({ tipo: "vivo" }), 15_000);
      try {
        const conversa = await perguntar({
          ctx: contexto,
          sb,
          conversaId: parsed.data.conversa,
          texto: parsed.data.pergunta,
          aoAndar: (texto) => enviar({ tipo: "andamento", texto }),
        });
        enviar({ tipo: "fim", conversa });
      } catch (e) {
        if (!(e instanceof ErroAssistente)) console.error("[assistente]", e);
        enviar({ tipo: "erro", texto: e instanceof ErroAssistente ? e.message : "Não foi possível responder agora. Tente de novo." });
      } finally {
        clearInterval(vivo);
        try {
          controle.close();
        } catch {}
      }
    },
  });
  return new Response(corpo, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
