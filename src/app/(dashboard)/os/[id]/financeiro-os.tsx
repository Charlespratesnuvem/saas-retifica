import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr } from "@/lib/os";
import { hojeSp, moeda } from "@/lib/vendas";
import { SITUACAO_COR, situacaoLabel, situacaoLancamento } from "@/lib/financeiro";
import { GerarConta } from "./gerar-conta";

/** Contas a receber da OS. Só para OS aprovada e papéis que veem o financeiro. */
export async function FinanceiroOs({ osId, podeGerar }: { osId: string; podeGerar: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lancamentos")
    .select("id, valor, valor_pago, vencimento, status, parcela, parcelas, pago_em")
    .eq("os_id", osId)
    .neq("status", "cancelado")
    .order("vencimento")
    .order("parcela");
  const contas = data ?? [];
  const hoje = hojeSp();
  const pago = contas.filter((c) => c.status === "pago").reduce((s, c) => s + Number(c.valor_pago), 0);
  const falta = contas.filter((c) => c.status === "aberto").reduce((s, c) => s + Number(c.valor), 0);

  return (
    <Card data-testid="financeiro-os">
      <CardHeader>
        <CardTitle className="text-base">Financeiro</CardTitle>
        <CardDescription>
          {contas.length ? `Recebido ${moeda(pago)} · falta receber ${moeda(falta)}` : "Esta OS ainda não tem conta a receber."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {contas.length ? (
          <ul className="divide-y text-sm">
            {contas.map((c) => {
              const s = situacaoLancamento(c.status, c.vencimento, hoje);
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/financeiro/${c.id}`} className="font-medium hover:underline">
                    {moeda(c.valor_pago ?? c.valor)}
                    {c.parcelas > 1 ? ` · parcela ${c.parcela}/${c.parcelas}` : ""}
                  </Link>
                  <span className="flex items-center gap-2 text-muted-foreground">
                    {c.pago_em ? `pago em ${dataBr(c.pago_em)}` : `vence em ${dataBr(c.vencimento)}`}
                    <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", SITUACAO_COR[s])}>{situacaoLabel(s, "receber")}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : podeGerar ? (
          <GerarConta osId={osId} />
        ) : null}
      </CardContent>
    </Card>
  );
}
