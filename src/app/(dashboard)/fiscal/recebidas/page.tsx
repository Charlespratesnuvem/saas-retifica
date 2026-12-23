import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { podeMovimentar } from "@/lib/estoque";
import { MANIFESTACAO_LABEL, PAPEIS_VER_FISCAL, podeCorrigirFiscal, podeEmitir } from "@/lib/notas";
import { dataBr } from "@/lib/os";
import { formatarDocumento } from "@/lib/validation/clientes";
import { moeda } from "@/lib/vendas";
import { AbasFiscal } from "../abas";
import { Buscar, Importar, Manifestar } from "./recebidas-client";

export const metadata: Metadata = { title: "Notas recebidas" };

export default async function RecebidasPage() {
  const ctx = await requireEmpresa(PAPEIS_VER_FISCAL);
  const supabase = await createClient();
  const { data: notas, error } = await supabase.from("notas_recebidas").select("*").order("emissao", { ascending: false }).limit(100);
  const chaves = (notas ?? []).map((n) => n.chave);
  const { data: importadas } = chaves.length
    ? await supabase.from("notas_entrada").select("id, chave").in("chave", chaves)
    : { data: [] };
  const noEstoque = new Map((importadas ?? []).map((n) => [n.chave, n.id]));

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Fiscal</h1>
      <AbasFiscal atual="/fiscal/recebidas" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Notas que fornecedores emitiram contra o CNPJ da empresa. A busca é automática a cada 6 horas. Para liberar o XML completo, registre
          a ciência.
        </p>
        {podeCorrigirFiscal(ctx.papel) ? <Buscar /> : null}
      </div>
      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar as notas recebidas.</p>
      ) : !notas?.length ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Nenhuma nota recebida ainda.</CardContent>
        </Card>
      ) : (
        <ul className="grid gap-2">
          {notas.map((n) => (
            <li key={n.chave} className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-[1fr_auto]" data-testid="nota-recebida">
              <div>
                <div className="font-medium">
                  {n.emitente_nome} · {moeda(n.valor)}
                </div>
                <div className="text-muted-foreground">
                  {n.emitente_documento ? `${formatarDocumento(n.emitente_documento)} · ` : ""}
                  emitida em {dataBr(n.emissao)}
                  {n.situacao !== "autorizada" ? ` · ${n.situacao}` : ""}
                  {n.manifestacao ? ` · ${MANIFESTACAO_LABEL[n.manifestacao] ?? n.manifestacao}` : ""}
                </div>
                <div className="text-xs break-all text-muted-foreground">{n.chave}</div>
              </div>
              <div className="flex flex-wrap items-start gap-3 sm:justify-end">
                {noEstoque.has(n.chave) ? (
                  <Link href={`/estoque/notas/${noEstoque.get(n.chave)}`} className="underline">
                    Ver no estoque
                  </Link>
                ) : n.completa && podeMovimentar(ctx.papel) ? (
                  <Importar chave={n.chave} />
                ) : null}
                {podeEmitir(ctx.papel) ? <Manifestar chave={n.chave} atual={n.manifestacao} /> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
