import { z } from "zod";

/**
 * Variáveis públicas (disponíveis no navegador). Next.js só embute
 * NEXT_PUBLIC_* quando acessadas literalmente, por isso a leitura explícita.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export function publicEnv() {
  return publicSchema.parse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}

/**
 * Monta uma URL absoluta no endereço público do app. Use em redirecionamentos
 * do servidor: atrás do proxy, request.nextUrl traz o host interno do
 * container (ex.: 0.0.0.0:3000), que não abre no navegador.
 */
export function urlPublica(caminho: string) {
  return new URL(caminho, publicEnv().NEXT_PUBLIC_APP_URL);
}
