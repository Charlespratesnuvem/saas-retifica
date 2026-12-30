import { autenticar, ESCOPO, urlDosMetadados } from "@/lib/mcp/oauth";
import { leituraConfigurada } from "@/lib/mcp/leitura";
import { paraAuthInfo, servidorMcp } from "@/lib/mcp/servidor";

/**
 * Servidor MCP, somente leitura. O 401 com resource_metadata é o que faz o
 * Claude abrir a tela de autorização.
 */
async function atender(request: Request) {
  if (!leituraConfigurada()) return Response.json({ error: "Acesso da IA não configurado neste servidor" }, { status: 503 });
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const conexao = token ? await autenticar(token) : null;
  if (!token || !conexao) {
    const erro = token ? 'error="invalid_token", ' : "";
    return Response.json(
      { error: token ? "invalid_token" : "unauthorized" },
      { status: 401, headers: { "WWW-Authenticate": `Bearer ${erro}resource_metadata="${urlDosMetadados()}", scope="${ESCOPO}"` } },
    );
  }
  return servidorMcp.fetch(request, { authInfo: paraAuthInfo(token, conexao) });
}

export { atender as GET, atender as POST, atender as DELETE };
