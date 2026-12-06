import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireUsuario } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PAPEL_LABEL } from "@/lib/validation/schemas";
import { escolherEmpresa } from "@/app/(dashboard)/actions";

export const metadata: Metadata = { title: "Escolher empresa" };

export default function SelecionarEmpresaPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-muted/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Escolha a empresa</CardTitle>
          <CardDescription>Você tem acesso a mais de uma retífica.</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
            <Lista />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}

async function Lista() {
  const ctx = await requireUsuario();
  if (ctx.empresas.length === 0) {
    return (
      <Button asChild>
        <Link href="/onboarding">Cadastrar minha retífica</Link>
      </Button>
    );
  }
  return (
    <ul className="grid gap-2">
      {ctx.empresas.map((e) => (
        <li key={e.id}>
          <form action={escolherEmpresa}>
            <input type="hidden" name="tenantId" value={e.id} />
            <Button type="submit" variant="outline" className="w-full justify-between">
              <span>{e.nome_fantasia}</span>
              <span className="text-xs text-muted-foreground">{PAPEL_LABEL[e.papel]}</span>
            </Button>
          </form>
        </li>
      ))}
    </ul>
  );
}
