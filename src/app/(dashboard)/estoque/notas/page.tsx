import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dataBr } from "@/lib/os";
import { podeMovimentar, SITUACAO_NOTA_LABEL } from "@/lib/estoque";
import { moeda } from "@/lib/vendas";
import { ImportarNota } from "./importar-nota";

export const metadata: Metadata = { title: "Notas de entrada" };

export default async function NotasPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const { data: notas, error } = await supabase
    .from("notas_entrada")
    .select("id, numero, serie, emissao, valor_total, status, created_at, fornecedores(nome, nome_fantasia)")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/estoque" className="text-sm text-muted-foreground hover:underline">
          ← Estoque
        </Link>
        <h1 className="text-2xl font-semibold">Notas de entrada</h1>
      </div>

      {podeMovimentar(ctx.papel) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Importar nota de compra</CardTitle>
            <CardDescription>
              Envie o XML que o fornecedor mandou por e-mail. Você confere os itens antes de entrar no estoque. Com o Fiscal conectado, as
              notas também chegam sozinhas em{" "}
              <Link href="/fiscal/recebidas" className="underline">
                Notas recebidas
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ImportarNota />
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as notas.</p>
      ) : !notas?.length ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nenhuma nota importada ainda.</CardContent>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Nota</th>
                <th className="px-3 py-2 font-medium">Fornecedor</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Emissão</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {notas.map((n) => {
                const f = n.fornecedores as unknown as { nome: string; nome_fantasia: string | null };
                return (
                  <tr key={n.id} className="border-t hover:bg-muted/30">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link href={`/estoque/notas/${n.id}`} className="font-medium hover:underline">
                        NF {n.numero}
                      </Link>
                      <span className="text-muted-foreground"> · série {n.serie}</span>
                    </td>
                    <td className="px-3 py-2">{f.nome_fantasia || f.nome}</td>
                    <td className="hidden px-3 py-2 whitespace-nowrap sm:table-cell">{dataBr(n.emissao)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{moeda(n.valor_total)}</td>
                    <td className="px-3 py-2">
                      <Badge variant={n.status === "lancada" ? "secondary" : "outline"}>{SITUACAO_NOTA_LABEL[n.status]}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
