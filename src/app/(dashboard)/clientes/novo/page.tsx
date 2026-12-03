import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { Card, CardContent } from "@/components/ui/card";
import { ClienteForm } from "../cliente-form";
import { PAPEIS_CADASTRO } from "../permissoes";

export const metadata: Metadata = { title: "Novo cliente" };

export default async function NovoClientePage() {
  await requireEmpresa(PAPEIS_CADASTRO);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/clientes" className="text-sm text-muted-foreground hover:underline">
          ← Clientes
        </Link>
        <h1 className="text-2xl font-semibold">Novo cliente</h1>
      </div>
      <Card>
        <CardContent className="pt-6">
          <ClienteForm />
        </CardContent>
      </Card>
    </div>
  );
}
