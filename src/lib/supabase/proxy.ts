import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv, urlPublica } from "@/lib/env";

/** Rotas que não exigem login. */
const ROTAS_PUBLICAS = [
  "/login",
  "/cadastro",
  "/recuperar-senha",
  "/convite",
  "/auth",
  "/p",
  "/api/webhooks",
  // Acesso da IA: cada rota confere o próprio token. A tela /oauth/autorizar exige login.
  "/api/mcp",
  "/api/oauth",
  "/.well-known",
];

function isPublica(pathname: string) {
  return ROTAS_PUBLICAS.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/**
 * Renova a sessão do Supabase a cada requisição e faz a checagem otimista de
 * login. A autorização de verdade acontece na camada de dados (src/lib/auth.ts)
 * e no RLS do banco.
 */
export async function updateSession(request: NextRequest) {
  const env = publicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Não colocar código entre createServerClient e getClaims().
  const { data } = await supabase.auth.getClaims();
  const logado = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!logado && !isPublica(pathname)) {
    const url = urlPublica("/login");
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  if (logado && (pathname === "/login" || pathname === "/cadastro")) {
    return NextResponse.redirect(urlPublica("/painel"));
  }

  return response;
}
