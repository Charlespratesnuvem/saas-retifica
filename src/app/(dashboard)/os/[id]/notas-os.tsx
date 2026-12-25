import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { FINALIDADE_LABEL, STATUS_NOTA_COR, STATUS_NOTA_LABEL, type StatusNota } from "@/lib/notas";
import { hojeSp, moeda } from "@/lib/vendas";
import { FaturarOs } from "./faturar-client";
import { GerarNotas, NotaConserto } from "./notas-os-client";

/** Notas fiscais da OS. A garantia só tem as de conserto. */
export async function NotasOs({
  osId,
  podeGerar,
  faturavel,
  emailCliente,
}: {
  osId: string;
  podeGerar: boolean;
  faturavel: boolean;
  emailCliente: string | null;
}) {
  const supabase = await createClient();
  const [{ data }, { data: fila }, { data: contas }, { data: conexao }, { data: cfg }] = await Promise.all([
    supabase
      .from("notas_fiscais")
      .select("id, finalidade, status, ambiente, numero, valor_total")
      .eq("os_id", osId)
      .order("created_at"),
    supabase.from("faturamentos").select("status, mensagem, ambiente").eq("os_id", osId).maybeSingle(),
    supabase.from("lancamentos").select("id, vencimento").eq("os_id", osId).eq("status", "aberto").order("vencimento"),
    supabase.from("integracoes_cobranca").select("id").eq("ativo", true).limit(1),
    supabase.from("fiscal_config").select("ambiente, emissao_automatica").maybeSingle(),
  ]);
  const hoje = hojeSp();
  const abertas = contas ?? [];
  // Tudo pago e com as notas enviadas: não sobra nada para faturar.
  const faturada = !abertas.length && fila?.status === "concluido" && fila.ambiente === cfg?.ambiente;
  const notas = data ?? [];
  return (
    <Card data-testid="notas-os">
      <CardHeader>
        <CardTitle className="text-base">Notas fiscais</CardTitle>
        <CardDescription>
          Serviços saem na NFS-e e peças da retífica na NF-e. Peças do cliente não são faturadas.
          {cfg?.emissao_automatica
            ? " Saem sozinhas quando a OS está pronta e paga, ou na entrega."
            : faturavel
              ? ""
              : " As notas são liberadas quando a OS fica pronta."}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {fila && fila.status !== "concluido" ? (
          <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm" role="status" data-testid="faturamento-aviso">
            {fila.ambiente !== cfg?.ambiente
              ? "Faturada no modo de teste. Para emitir com valor fiscal, use Faturar OS."
              : fila.status === "conferir"
                ? `Falta conferir para emitir: ${fila.mensagem ?? "veja as notas abaixo"}. Depois de corrigir, a emissão continua sozinha.`
                : "Notas na fila de emissão."}
          </p>
        ) : null}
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
              <>
                {faturada ? null : (
                  <FaturarOs
                    osId={osId}
                    hoje={hoje}
                    vencimento={abertas[0] && abertas[0].vencimento > hoje ? abertas[0].vencimento : hoje}
                    conectado={!!conexao?.length}
                    jaParcelada={abertas.length !== 1}
                    emailCliente={emailCliente}
                  />
                )}
                <details>
                  <summary className="cursor-pointer text-sm underline">Só criar os rascunhos, para conferir antes</summary>
                  <div className="mt-3">
                    <GerarNotas osId={osId} />
                  </div>
                </details>
              </>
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
