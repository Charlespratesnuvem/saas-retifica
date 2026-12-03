import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AvisoPermissao } from "./aviso-permissao";

export const metadata: Metadata = { title: "Painel" };

export default function PainelPage() {
  return (
    <div className="grid gap-6">
      <Suspense fallback={<h1 className="text-2xl font-semibold">Painel</h1>}>
        <Titulo />
      </Suspense>
      <Suspense>
        <AvisoPermissao />
      </Suspense>
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <Link href="/os" className="hover:underline">
                Ordens de Serviço
              </Link>
            </CardTitle>
            <CardDescription>Abertura, conferência e fotos da recepção. Kanban de chão de fábrica em seguida.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <Link href="/clientes" className="hover:underline">
                Clientes e motores
              </Link>
            </CardTitle>
            <CardDescription>Cadastro de clientes, contatos e motores, com busca por nome, documento ou telefone.</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Análise Dimensional e Diagnóstico</CardTitle>
            <CardDescription>Chega na Fase 1, com fichas de tolerância por modelo de motor.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  );
}

async function Titulo() {
  const ctx = await requireEmpresa();
  const primeiroNome = ctx.nome.split(" ")[0];
  return (
    <div>
      <h1 className="text-2xl font-semibold">{primeiroNome ? `Olá, ${primeiroNome}` : "Painel"}</h1>
      <p className="text-sm text-muted-foreground">{ctx.empresa.nome_fantasia}</p>
    </div>
  );
}
