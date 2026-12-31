import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { publicEnv, urlPublica } from "@/lib/env";
import { assinar, sha256, tokenAleatorio } from "@/lib/cripto";
import { createAdminClient } from "@/lib/supabase/admin";

export const ESCOPO = "leitura";
export const ESCOPOS = [ESCOPO, "offline_access"];
export const emissor = () => new URL(publicEnv().NEXT_PUBLIC_APP_URL).origin;
export const urlDoRecurso = () => urlPublica("/api/mcp").toString();
export const urlDosMetadados = () => urlPublica("/.well-known/oauth-protected-resource/api/mcp").toString();

/**
 * Aplicativos que podem receber a autorização, pelo endereço de retorno. O nome
 * mostrado ao usuário sai daqui, nunca do que o aplicativo declarou.
 */
const APLICATIVOS: Record<string, string> = {
  "claude.ai": "Claude",
  "claude.com": "Claude",
  "chatgpt.com": "ChatGPT",
};
const LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type Destino = { nome: string; host: string; local: boolean };

/** Quem recebe o código neste endereço; null se o endereço não é aceito. */
export function destinoDoRetorno(uri: string, nomeDeclarado?: string): Destino | null {
  if (!URL.canParse(uri)) return null;
  const u = new URL(uri);
  if (u.username || u.password || u.hash) return null;
  if (u.protocol === "http:" && LOCAIS.has(u.hostname))
    return { nome: `${nomeDeclarado || "Programa"} (neste computador)`, host: u.host, local: true };
  if (u.protocol === "https:" && !u.port && Object.hasOwn(APLICATIVOS, u.hostname))
    return { nome: APLICATIVOS[u.hostname], host: u.hostname, local: false };
  return null;
}

// ---------------------------------------------------------------------------
// Registro dinâmico (RFC 7591) sem tabela: o client_id é o cadastro assinado.
// ---------------------------------------------------------------------------
const cadastroSchema = z.object({ n: z.string().max(40), r: z.array(z.string().max(300)).min(1).max(5) });
type Cadastro = z.output<typeof cadastroSchema>;
const CONTEXTO = "oauth-cliente";

export function criarClientId(c: Cadastro) {
  const corpo = Buffer.from(JSON.stringify(c)).toString("base64url");
  return `${corpo}.${assinar(corpo, CONTEXTO)}`;
}

function lerCadastroAssinado(id: string): Cadastro | null {
  const [corpo, assinatura, sobra] = id.split(".");
  if (!corpo || !assinatura || sobra !== undefined) return null;
  // Compara hashes: o tempo da comparação não revela a assinatura certa.
  if (sha256(assinatura) !== sha256(assinar(corpo, CONTEXTO))) return null;
  return cadastroSchema.parse(JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")));
}

const documentoSchema = z.object({
  client_id: z.string(),
  client_name: z.string().transform((n) => n.slice(0, 40)).default(""),
  redirect_uris: z.array(z.string().max(300)).min(1).max(20),
});

/**
 * Client ID Metadata Document: o client_id é o endereço de um JSON com o
 * cadastro. Só busca nos domínios de APLICATIVOS, sem seguir redirecionamento.
 */
async function buscarDocumento(id: string): Promise<Cadastro | null> {
  const u = URL.canParse(id) ? new URL(id) : null;
  if (!u || u.protocol !== "https:" || u.port || u.username || u.password || u.hash || !Object.hasOwn(APLICATIVOS, u.hostname)) return null;
  try {
    const r = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" }, next: { revalidate: 3600 } });
    if (!r.ok) throw new Error(`status ${r.status}`);
    const d = documentoSchema.parse(await r.json());
    return d.client_id === id ? { n: d.client_name, r: d.redirect_uris } : null;
  } catch (e) {
    console.error("[oauth] documento do aplicativo", id, e);
    return null;
  }
}

const lerCliente = async (id: string) => (id.startsWith("https://") ? buscarDocumento(id) : lerCadastroAssinado(id));

/** Endereço local vale em qualquer porta (RFC 8252); os outros, só idênticos. */
export function retornoCadastrado(c: Cadastro, uri: string) {
  const semPorta = (x: string) => {
    const u = new URL(x);
    if (u.protocol === "http:" && LOCAIS.has(u.hostname)) u.port = "";
    return u.toString();
  };
  if (c.r.includes(uri)) return true;
  return URL.canParse(uri) && new URL(uri).protocol === "http:" && c.r.some((r) => URL.canParse(r) && semPorta(r) === semPorta(uri));
}

// ---------------------------------------------------------------------------
// Pedido de autorização
// ---------------------------------------------------------------------------
const pedidoSchema = z.object({
  response_type: z.literal("code"),
  client_id: z.string().max(3000),
  redirect_uri: z.string().max(2000),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(2000).optional(),
  resource: z.string().max(500).optional(),
});
export type Pedido = z.output<typeof pedidoSchema>;

/**
 * Confere o pedido. Qualquer problema vira mensagem na nossa tela, e não um
 * retorno ao aplicativo: não se redireciona para endereço ainda não conferido.
 */
export async function lerPedido(bruto: Record<string, unknown>): Promise<{ pedido: Pedido; destino: Destino } | { erro: string }> {
  const parsed = pedidoSchema.safeParse(bruto);
  if (!parsed.success) return { erro: "O pedido de conexão veio incompleto. Volte ao aplicativo de IA e comece de novo." };
  const pedido = parsed.data;
  const cadastro = await lerCliente(pedido.client_id);
  if (!cadastro) return { erro: "O aplicativo não está registrado. Remova o conector no aplicativo de IA e adicione de novo." };
  const destino = retornoCadastrado(cadastro, pedido.redirect_uri) ? destinoDoRetorno(pedido.redirect_uri, cadastro.n) : null;
  if (!destino) return { erro: "O endereço de retorno deste aplicativo não é aceito." };
  if (!recursoValido(pedido.resource)) return { erro: "Este pedido é para outro sistema." };
  return { pedido, destino };
}

export const recursoValido = (r: string | undefined | null) => !r || r.replace(/\/$/, "") === urlDoRecurso();

/** Grava o código e devolve o endereço de retorno ao aplicativo. */
export async function autorizar(p: { tenantId: string; userId: string; pedido: Pedido; destino: Destino }) {
  const codigo = tokenAleatorio();
  const { error } = await createAdminClient().rpc("ia_autorizar", {
    p_tenant: p.tenantId,
    p_user: p.userId,
    p_hash: sha256(codigo),
    p_aplicativo: p.destino.nome,
    p_cliente_hash: sha256(p.pedido.client_id),
    p_redirect_uri: p.pedido.redirect_uri,
    p_desafio: p.pedido.code_challenge,
  });
  if (error) return { error };
  return { url: retorno(p.pedido, { code: codigo }) };
}

export function retorno(pedido: Pedido, extra: Record<string, string>) {
  const u = new URL(pedido.redirect_uri);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  if (pedido.state !== undefined) u.searchParams.set("state", pedido.state);
  u.searchParams.set("iss", emissor());
  return u.toString();
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------
export const desafioDe = (verificador: string) => createHash("sha256").update(verificador).digest("base64url");

const novosTokens = () => ({ acesso: `ia_${tokenAleatorio()}`, renovacao: `iar_${tokenAleatorio()}` });

async function emitir(funcao: "ia_trocar_codigo" | "ia_renovar", args: Record<string, string>) {
  const t = novosTokens();
  const { data, error } = await createAdminClient().rpc(funcao, {
    ...args,
    p_acesso: sha256(t.acesso),
    p_renovacao: sha256(t.renovacao),
  });
  if (error) throw new Error(`${funcao}: ${error.message}`);
  if (data !== true) return null;
  return { access_token: t.acesso, token_type: "Bearer", expires_in: 3600, refresh_token: t.renovacao, scope: ESCOPOS.join(" ") };
}

export const trocarCodigo = (d: { code: string; client_id: string; redirect_uri: string; code_verifier: string }) =>
  emitir("ia_trocar_codigo", {
    p_hash: sha256(d.code),
    p_cliente_hash: sha256(d.client_id),
    p_redirect_uri: d.redirect_uri,
    p_desafio: desafioDe(d.code_verifier),
  });

export const renovar = (d: { refresh_token: string; client_id: string }) =>
  emitir("ia_renovar", { p_hash: sha256(d.refresh_token), p_cliente_hash: sha256(d.client_id) });

export type Conexao = { conexao_id: string; tenant_id: string; user_id: string };

export async function autenticar(token: string): Promise<Conexao | null> {
  if (!/^ia_[0-9a-f]{64}$/.test(token)) return null;
  const { data, error } = await createAdminClient().rpc("ia_autenticar", { p_hash: sha256(token) });
  if (error) throw new Error(`ia_autenticar: ${error.message}`);
  return (data as Conexao[])[0] ?? null;
}
