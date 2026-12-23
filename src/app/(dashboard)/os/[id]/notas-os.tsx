import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { FINALIDADE_LABEL, STATUS_NOTA_COR, STATUS_NOTA_LABEL, type StatusNota } from "@/lib/notas";
import { moeda } from "@/lib/vendas";
import { GerarNotas, NotaConserto } from "./notas-os-client";

/** Notas fiscais da OS. A garantia só tem as de conserto. */
export async function NotasOs({ osId, podeGerar, faturavel }: { osId: string; podeGerar: boolean; faturavel: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("notas_fiscais")
    .select("id, finalidade, status, ambiente, numero, valor_total")
    .eq("os_id", osId)
    .order("created_at");
  const notas = data ?? [];
  return (
    <Card data-testid="notas-os">
      <CardHeader>
        <CardTitle className="text-base">Notas fiscais</CardTitle>
        <CardDescription>
          Serviços saem na NFS-e e peças da retífica na NF-e. Peças do cliente não são faturadas.
          {faturavel ? "" : " As notas são liberadas quando a OS fica pronta."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {notas.length ? (
          <ul className="divide-y text-sm">
            {notas.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/fiscal/${n.id}`} className="font-medium hover:underline">
                  {FINALIDADE_LABEL[n.finalidade]}
                  {n.numero ? ` nº ${n.numero}` : ""} · {moeda(n.valor_total)}
                </Link>
                <span className="flex items-center gap-2">
                  {n.ambiente === "homologacao" ? <span className="text-xs text-muted-foreground">teste</span> : null}
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_NOTA_COR[n.status as StatusNota])}>
                    {STATUS_NOTA_LABEL[n.status as StatusNota]}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {podeGerar ? (
          <>
            {faturavel ? (
              <div>
                <GerarNotas osId={osId} />
              </div>
            ) : null}
            <details>
              <summary className="cursor-pointer text-sm underline">Nota de entrada ou retorno do motor</summary>
              <div className="mt-3">
                <NotaConserto osId={osId} />
              </div>
            </details>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
