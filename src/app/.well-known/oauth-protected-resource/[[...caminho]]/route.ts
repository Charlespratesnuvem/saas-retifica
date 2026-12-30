import { ESCOPOS, emissor, urlDoRecurso } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

/** Metadados do recurso (RFC 9728): na raiz e em /api/mcp. */
export async function GET(_: Request, { params }: { params: Promise<{ caminho?: string[] }> }) {
  const caminho = (await params).caminho?.join("/");
  if (caminho && caminho !== "api/mcp") return new Response(null, { status: 404 });
  return Response.json({
    resource: urlDoRecurso(),
    authorization_servers: [emissor()],
    scopes_supported: ESCOPOS,
    bearer_methods_supported: ["header"],
    resource_name: "Gestão de Retífica",
  });
}
