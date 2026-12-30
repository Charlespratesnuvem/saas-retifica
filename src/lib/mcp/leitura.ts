import "server-only";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Supabase } from "@/lib/assistente/acoes";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import type { Conexao } from "./oauth";

export const leituraConfigurada = () => Boolean(serverEnv().SUPABASE_JWT_SECRET);

/**
 * Cliente do Supabase em nome da conexão: papel authenticated, com o usuário e
 * a empresa dela, então valem o RLS e os papéis das telas. O JWT dura 1 minuto
 * e não sai do servidor. Só faz GET e HEAD, que o PostgREST executa em
 * transação READ ONLY.
 */
export function clienteDeLeitura(c: Conexao): Supabase {
  const segredo = serverEnv().SUPABASE_JWT_SECRET;
  if (!segredo) throw new Error("SUPABASE_JWT_SECRET não configurada");
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon } = publicEnv();
  const agora = Math.floor(Date.now() / 1000);
  const parte = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const corpo = `${parte({ alg: "HS256", typ: "JWT" })}.${parte({
    sub: c.user_id,
    role: "authenticated",
    aud: "authenticated",
    empresa_fixa: c.tenant_id,
    iat: agora - 5,
    exp: agora + 60,
  })}`;
  const jwt = `${corpo}.${createHmac("sha256", segredo).update(corpo).digest("base64url")}`;
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    accessToken: async () => jwt,
    global: {
      fetch: (alvo, init) => {
        const metodo = init?.method?.toUpperCase() ?? "GET";
        if (metodo !== "GET" && metodo !== "HEAD") throw new Error("O acesso da IA é somente leitura");
        return fetch(alvo, init);
      },
    },
  });
}
