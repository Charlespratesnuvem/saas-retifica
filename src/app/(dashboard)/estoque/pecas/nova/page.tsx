import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { Card, CardContent } from "@/components/ui/card";
import { PAPEIS_ESTOQUE } from "@/lib/estoque";
import { PecaForm } from "../../peca-form";
import { listarGruposFiscais } from "../grupos";
import { listarModelos } from "../modelos";

export const metadata: Metadata = { title: "Nova peça" };

export default async function NovaPecaPage() {
  await requireEmpresa(PAPEIS_ESTOQUE);
  const [modelos, grupos] = await Promise.all([listarModelos(), listarGruposFiscais("peca")]);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/estoque" className="text-sm text-muted-foreground hover:underline">
          ← Estoque
        </Link>
        <h1 className="text-2xl font-semibold">Nova peça</h1>
        <p className="text-sm text-muted-foreground">
          O saldo começa em zero. Dê entrada pela nota de compra (XML) ou por uma entrada manual.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <PecaForm modelos={modelos} grupos={grupos} />
        </CardContent>
      </Card>
    </div>
  );
}
