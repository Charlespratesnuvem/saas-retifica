import { z } from "zod";
import { criarClientId, destinoDoRetorno } from "@/lib/mcp/oauth";

const schema = z.object({
  client_name: z.string().trim().transform((n) => n.replace(/\s+/g, " ").slice(0, 40)).default(""),
  redirect_uris: z.array(z.string().max(300)).min(1).max(5),
});

/** Registro dinâmico de aplicativo (RFC 7591). Não grava nada: ver src/lib/mcp/oauth.ts. */
export async function POST(request: Request) {
  const corpo = schema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return Response.json({ error: "invalid_client_metadata" }, { status: 400 });
  const { client_name, redirect_uris } = corpo.data;
  if (!redirect_uris.every((u) => destinoDoRetorno(u))) {
    return Response.json({ error: "invalid_redirect_uri", error_description: "Aplicativo ainda não aceito por este sistema" }, { status: 400 });
  }
  return Response.json(
    {
      client_id: criarClientId({ n: client_name, r: redirect_uris }),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name,
      redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
