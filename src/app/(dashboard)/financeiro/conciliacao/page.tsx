import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr } from "@/lib/os";
import { moeda } from "@/lib/vendas";
import { podeFinanceiro } from "@/lib/financeiro";
import { AtualizarAgora, Desfazer } from "./botoes";
import { EnviarExtrato } from "./enviar-extrato";
import { Movimento } from "./movimento";
import type { Sugestao } from "./tipos";

export const metadata: Metadata = { title: "Conciliação bancária" };

const POR_PAGINA = 20;
const ABAS = { pendente: "Para conferir", conciliada: "Conferidos", ignorada: "Sem efeito" } as const;
type Aba = keyof typeof ABAS;

const MOTIVO: Record<string, string> = {
  taxa_cobranca: "Taxa já descontada no recebimento",
  estorno: "Cobrança estornada: entrou e voltou",
  interna: "Entra e sai, sem efeito no resultado",
  transferencia: "Transferência entre contas",
  outro: "Ignorado",
};

export default async function ConciliacaoPage(props: PageProps<"/financeiro/conciliacao">) {
  const ctx = await requireEmpresa(["owner", "admin", "financeiro", "contador"]);
  const sp = await props.searchParams;
  const aba: Aba = typeof sp.aba === "string" && sp.aba in ABAS ? (sp.aba as Aba) : "pendente";
  const pagina = Math.max(1, Number.parseInt(String(sp.pagina ?? "1"), 10) || 1);
  const podeConferir = podeFinanceiro(ctx.papel);
  const supabase = await createClient();

  const [{ data: contas }, { count: pendentes }, { data: integracao }, { data: linhas, count, error }] = await Promise.all([
    supabase.from("contas_bancarias").select("id, origem, nome, saldo, saldo_em, extrato_ate, sincronizado_em, erro, integracoes_cobranca(ativo)").order("created_at"),
    supabase.from("extrato_linhas").select("id", { count: "exact", head: true }).eq("situacao", "pendente"),
    supabase.from("integracoes_cobranca").select("id").eq("ativo", true).maybeSingle(),
    supabase
      .from("extrato_linhas")
      .select(
        `id, data, valor, descricao, motivo, observacao, automatica, contas_bancarias(nome),
         extrato_vinculos(criou, deu_baixa, lancamentos(id, descricao, parcela, parcelas, valor, valor_pago, cobranca_id))`,
        { count: "exact" },
      )
      .eq("situacao", aba)
      .order("data", { ascending: false })
      .order("id")
      .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1),
  ]);

  const { data: dicas } =
    aba === "pendente" && linhas?.length
      ? await supabase.rpc("extrato_sugestoes", { p_linhas: linhas.map((l) => l.id) })
      : { data: [] };
  const dica = new Map(
    ((dicas ?? []) as { linha_id: string; sugestoes: Sugestao[]; transferencia: boolean; repetida: boolean }[]).map((d) => [d.linha_id, d]),
  );
  const nomeConta = (l: { contas_bancarias: unknown }) => (l.contas_bancarias as { nome: string }).nome;
  const paginas = Math.max(1, Math.ceil((count ?? 0) / POR_PAGINA));
  const endereco = (a: Aba, p = 1) =>
    `/financeiro/conciliacao${a === "pendente" && p === 1 ? "" : `?${new URLSearchParams({ aba: a, ...(p > 1 ? { pagina: String(p) } : {}) })}`}`;

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/financeiro" className="text-sm text-muted-foreground hover:underline">
          ← Financeiro
        </Link>
        <h1 className="text-2xl font-semibold">Conciliação bancária</h1>
        <p className="text-sm text-muted-foreground">
          O sistema compara o extrato do banco com as contas e resolve o que tem par certo. Aqui fica só o que precisa de você.
        </p>
      </div>

      {contas?.length ? (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="Contas bancárias">
          {contas.map((c) => {
            const ligada = c.origem === "cobranca" && (c.integracoes_cobranca as unknown as { ativo: boolean } | null)?.ativo;
            return (
              <li key={c.id} className="grid content-start gap-1 rounded-md border p-3 text-sm" data-testid="conta-bancaria">
                <span className="font-medium">{c.nome}</span>
                {c.saldo !== null ? (
                  <span>
                    Saldo de <strong>{moeda(c.saldo)}</strong> em {dataBr(c.saldo_em)}
                  </span>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  {ligada
                    ? c.sincronizado_em
                      ? `Lido sozinho. Última leitura: ${dataBr(c.sincronizado_em, true)}`
                      : "Lido sozinho"
                    : c.origem === "cobranca"
                      ? "Conta desconectada"
                      : c.extrato_ate
                        ? `Extrato até ${dataBr(c.extrato_ate)}`
                        : "Sem movimentos"}
                </span>
                {c.erro ? (
                  <span role="alert" className="text-destructive">
                    {c.erro}
                  </span>
                ) : null}
                {ligada && podeConferir ? (
                  <span className="mt-1">
                    <AtualizarAgora />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {podeConferir ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Enviar extrato do banco</CardTitle>
            <CardDescription>
              No Cora: Ver extrato, Exportar extrato, formato OFX. Outros bancos também servem. Pode enviar o mesmo período de novo: nada
              entra repetido.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <EnviarExtrato />
            {!contas?.some((c) => c.origem === "cobranca") ? (
              <p className="text-sm text-muted-foreground">
                {integracao
                  ? "O extrato do Asaas aparece aqui sozinho em até uma hora depois da conexão."
                  : "Com a conta do Asaas conectada em Cobrança online, o extrato dela é lido sozinho e não precisa de arquivo."}
              </p>
            ) : null}
            {integracao && !contas?.some((c) => c.origem === "cobranca") ? (
              <div>
                <AtualizarAgora />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <nav aria-label="Situação dos movimentos" className="flex gap-1 overflow-x-auto border-b">
        {(Object.keys(ABAS) as Aba[]).map((a) => (
          <Link
            key={a}
            href={endereco(a)}
            aria-current={aba === a ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 border-transparent px-4 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground",
              aba === a && "border-primary font-medium text-foreground",
            )}
          >
            {ABAS[a]}
            {a === "pendente" && pendentes ? ` (${pendentes})` : ""}
          </Link>
        ))}
      </nav>

      {error ? (
        <p className="text-sm text-destructive">Não foi possível carregar os movimentos.</p>
      ) : !linhas?.length ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {aba !== "pendente"
            ? "Nenhum movimento aqui."
            : contas?.some((c) => c.extrato_ate)
              ? "Tudo conferido."
              : "Nenhum extrato ainda. Envie o arquivo do banco para começar."}
        </p>
      ) : aba === "pendente" ? (
        <ul className="grid gap-3">
          {linhas.map((l) => {
            const d = dica.get(l.id);
            return (
              <Movimento
                key={l.id}
                podeConferir={podeConferir}
                m={{
                  id: l.id,
                  data: l.data,
                  valor: Number(l.valor),
                  descricao: l.descricao,
                  conta: nomeConta(l),
                  tarifa: Number(l.valor) < 0 && /\b(tarifa|taxa|iof)\b/i.test(l.descricao),
                  sugestoes: d?.sugestoes ?? [],
                  transferencia: d?.transferencia ?? false,
                  repetida: d?.repetida ?? false,
                }}
              />
            );
          })}
        </ul>
      ) : (
        <ul className="divide-y rounded-md border">
          {linhas.map((l) => {
            const vinculos = l.extrato_vinculos as unknown as {
              criou: boolean;
              deu_baixa: boolean;
              lancamentos: {
                id: string;
                descricao: string;
                parcela: number;
                parcelas: number;
                valor: number;
                valor_pago: number | null;
                cobranca_id: string | null;
              };
            }[];
            const daCobranca = l.motivo === "taxa_cobranca" || l.motivo === "estorno" || vinculos.some((v) => v.lancamentos.cobranca_id);
            const reabre = vinculos.some((v) => v.deu_baixa);
            const cancela = vinculos.some((v) => v.criou);
            return (
              <li key={l.id} className="grid gap-1 p-3 text-sm" data-testid="movimento">
                <div className="flex flex-wrap justify-between gap-x-4">
                  <span className="min-w-0 break-words">
                    {dataBr(l.data)} · {l.descricao}
                  </span>
                  <span className="font-medium whitespace-nowrap">{moeda(l.valor)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    {vinculos.map((v, i) => (
                      <span key={v.lancamentos.id}>
                        {i ? " + " : "→ "}
                        <Link href={`/financeiro/${v.lancamentos.id}`} className="underline">
                          {v.lancamentos.descricao}
                          {v.lancamentos.parcelas > 1 ? ` (${v.lancamentos.parcela}/${v.lancamentos.parcelas})` : ""}
                        </Link>
                      </span>
                    ))}
                    {l.motivo ? MOTIVO[l.motivo] : ""}
                    {l.observacao ? `: ${l.observacao}` : ""}
                    {l.automatica ? " · conferido sozinho" : ""} · {nomeConta(l)}
                  </span>
                  {podeConferir && !daCobranca ? (
                    <Desfazer
                      id={l.id}
                      aviso={
                        reabre
                          ? "A conta volta a ficar em aberto."
                          : cancela
                            ? "O lançamento criado será cancelado."
                            : "O movimento volta para a conferência."
                      }
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {paginas > 1 ? (
        <nav aria-label="Paginação" className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          {pagina > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={endereco(aba, pagina - 1)}>Anterior</Link>
            </Button>
          ) : null}
          <span>
            Página {pagina} de {paginas}
          </span>
          {pagina < paginas ? (
            <Button asChild variant="outline" size="sm">
              <Link href={endereco(aba, pagina + 1)}>Próxima</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
