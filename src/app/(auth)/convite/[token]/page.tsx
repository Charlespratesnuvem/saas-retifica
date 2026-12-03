import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getContexto } from "@/lib/auth";
import { PAPEL_LABEL, type Papel } from "@/lib/validation/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AceitarConviteButton } from "./aceitar-button";

export const metadata: Metadata = { title: "Convite" };

export default function ConvitePage({ params }: PageProps<"/convite/[token]">) {
  return (
    <Card>
      <Suspense fallback={<CardHeader><CardDescription>Carregando convite…</CardDescription></CardHeader>}>
        <Convite params={params} />
      </Suspense>
    </Card>
  );
}

async function Convite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("obter_convite", { p_token: token });
  const convite = Array.isArray(data) ? data[0] : null;

  if (!convite || convite.aceito || convite.expirado) {
    return (
      <CardHeader>
        <CardTitle>Convite indisponível</CardTitle>
        <CardDescription>
          {convite?.aceito
            ? "Este convite já foi usado."
            : convite?.expirado
              ? "Este convite expirou. Peça um novo ao administrador da retífica."
              : "Convite não encontrado. Confira o link recebido por e-mail."}
        </CardDescription>
      </CardHeader>
    );
  }

  const ctx = await getContexto();
  const papel = PAPEL_LABEL[convite.role as Papel] ?? convite.role;
  const destino = encodeURIComponent(`/convite/${token}`);

  return (
    <>
      <CardHeader>
        <CardTitle>Convite para {convite.empresa}</CardTitle>
        <CardDescription>
          Você foi convidado como <strong>{papel}</strong> para o e-mail {convite.email}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!ctx ? (
          <>
            <Button asChild>
              <Link href={`/cadastro?next=${destino}`}>Criar conta com {convite.email}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={`/login?next=${destino}`}>Já tenho conta</Link>
            </Button>
          </>
        ) : ctx.email.toLowerCase() !== convite.email ? (
          <p className="text-sm text-destructive" role="alert">
            Você está logado como {ctx.email}. Saia e entre com {convite.email} para aceitar.
          </p>
        ) : (
          <AceitarConviteButton token={token} />
        )}
      </CardContent>
    </>
  );
}
