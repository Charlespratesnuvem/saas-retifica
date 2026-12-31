import { ESCOPOS, emissor } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";

/** Metadados do servidor de autorização (RFC 8414). */
export function GET() {
  const base = emissor();
  return Response.json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/autorizar`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/registrar`,
    scopes_supported: ESCOPOS,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
  });
}
