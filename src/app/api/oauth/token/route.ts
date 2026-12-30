import { z } from "zod";
import { recursoValido, renovar, trocarCodigo } from "@/lib/mcp/oauth";

const texto = z.string().min(1).max(3000);
const schema = z.discriminatedUnion("grant_type", [
  z.object({
    grant_type: z.literal("authorization_code"),
    code: texto,
    client_id: texto,
    redirect_uri: texto,
    code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
    resource: texto.optional(),
  }),
  z.object({ grant_type: z.literal("refresh_token"), refresh_token: texto, client_id: texto, resource: texto.optional() }),
]);

const responder = (corpo: object, status = 200) =>
  Response.json(corpo, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return responder({ error: "invalid_request" }, 400);
  const dados = Object.fromEntries(form);
  const parsed = schema.safeParse(dados);
  if (!parsed.success) {
    const conhecido = ["authorization_code", "refresh_token"].includes(String(dados.grant_type));
    return responder({ error: conhecido || !dados.grant_type ? "invalid_request" : "unsupported_grant_type" }, 400);
  }
  const d = parsed.data;
  if (!recursoValido(d.resource)) return responder({ error: "invalid_target" }, 400);
  try {
    const tokens = d.grant_type === "authorization_code" ? await trocarCodigo(d) : await renovar(d);
    return tokens ? responder(tokens) : responder({ error: "invalid_grant" }, 400);
  } catch (e) {
    console.error("[oauth] token", e);
    return responder({ error: "server_error" }, 500);
  }
}
