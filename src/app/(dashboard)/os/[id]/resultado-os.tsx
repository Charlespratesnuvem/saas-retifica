import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { hojeSp, moeda } from "@/lib/vendas";
import { NovoCusto } from "./faturar-client";

type Resultado = { receita: number; pecas: number; outros: number; taxas: number; imposto: number; lucro: number };

/** Custo e lucro da OS. Só para quem vê contas a pagar. */
export async function ResultadoOs({ osId, podeLancar }: { osId: string; podeLancar: boolean }) {
  const supabase = await createClient();
  const [{ data }, { data: custos }] = await Promise.all([
    supabase.rpc("resultado_os", { p_os_id: osId }),
    supabase
      .from("lancamentos")
      .select("id, descricao, valor, valor_pago, status")
      .eq("custo_os_id", osId)
      .neq("status", "cancelado")
      .order("created_at"),
  ]);
  const r = data as Resultado | null;
  if (!r) return null;
  const linhas: [string, number][] = [
    ["Valor da OS", r.receita],
    ["Peças da retífica (custo)", -r.pecas],
    ["Outros custos lançados", -r.outros],
    ["Taxas da cobrança online", -r.taxas],
    ["Imposto do Simples (estimado pelas notas)", -r.imposto],
  ];
  return (
    <Card data-testid="resultado-os">
      <CardHeader>
        <CardTitle className="text-base">Custos e resultado</CardTitle>
        <CardDescription>
          Peças, taxas e imposto entram sozinhos. Mão de obra própria e despesas fixas não estão nesta conta.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <dl className="grid gap-1">
          {linhas.map(([rotulo, valor], i) =>
            i === 0 || valor !== 0 ? (
              <div key={rotulo} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{rotulo}</dt>
                <dd>{moeda(valor)}</dd>
              </div>
            ) : null,
          )}
          <div className="flex justify-between gap-3 border-t pt-1 font-medium">
            <dt>Resultado</dt>
            <dd data-testid="lucro-os" className={r.lucro < 0 ? "text-destructive" : undefined}>
              {moeda(r.lucro)}
              {r.receita > 0 ? ` (${Math.round((r.lucro / r.receita) * 100)}%)` : ""}
            </dd>
          </div>
        </dl>
        {custos?.length ? (
          <ul className="divide-y border-t">
            {custos.map((c) => (
              <li key={c.id} className="flex justify-between gap-3 py-2">
                <Link href={`/financeiro/${c.id}`} className="hover:underline">
                  {c.descricao}
                </Link>
                <span className="text-muted-foreground">
                  {moeda(c.valor_pago ?? c.valor)} · {c.status === "pago" ? "paga" : "a pagar"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {podeLancar ? (
          <details>
            <summary className="cursor-pointer underline">Lançar custo desta OS</summary>
            <div className="mt-3">
              <NovoCusto osId={osId} hoje={hojeSp()} />
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}
