import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dataBr, numeroOs } from "@/lib/os";
import type { CobrancaSemAutorizacao } from "@/lib/quadro";
import { moeda, quantidadeBr, type ItemOrcamento, type Orcamento } from "@/lib/vendas";
import { Resposta } from "./resposta";

export const metadata: Metadata = {
  title: "Orçamento do motor",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Publico = {
  numero: number;
  situacao: "aguardando" | "aprovado" | "recusado" | "vencido" | "em_revisao" | "encerrado";
  enviado_em: string | null;
  aprovado_em: string | null;
  aprovado_por: string | null;
  recusado_em: string | null;
  empresa: { nome: string; telefone: string | null; email: string | null };
  cliente: string;
  motor: string;
  portal_token: string;
  orcamento: Orcamento;
  sem_autorizacao: CobrancaSemAutorizacao | null;
  analise: { diagnostico: string | null; recomendacoes: string | null } | null;
};

function Tabela({ titulo, itens, semValor = false }: { titulo: string; itens: ItemOrcamento[]; semValor?: boolean }) {
  if (!itens.length) return null;
  return (
    <section className="grid gap-2" aria-label={titulo}>
      <h2 className="text-base font-medium">{titulo}</h2>
      <ul className="divide-y rounded-lg border text-sm">
        {itens.map((i, n) => (
          <li key={n} className="flex items-start justify-between gap-3 px-3 py-2">
            <span>
              {i.descricao}
              <span className="block text-xs text-muted-foreground">
                {quantidadeBr(i.quantidade)} {i.unidade}
                {!semValor && Number(i.quantidade) !== 1 ? ` × ${moeda(i.valor_unitario)}` : ""}
              </span>
            </span>
            <span className="whitespace-nowrap">{semValor ? "do cliente" : moeda(i.valor_total)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function OrcamentoPublicoPage(props: PageProps<"/p/orcamento/[token]">) {
  const { token } = await props.params;
  if (!/^[0-9a-f]{48}$/.test(token)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("orcamento_publico", { p_token: token });
  if (error) console.error("[orcamento]", error);
  if (!data) notFound();
  const o = data as Publico;
  const orc = o.orcamento;
  const servicos = orc.itens.filter((i) => i.tipo === "servico");
  const pecas = orc.itens.filter((i) => i.tipo === "peca" && i.origem_peca === "retifica");
  const pecasCliente = orc.itens.filter((i) => i.tipo === "peca" && i.origem_peca === "cliente");

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-8">
      <header className="grid gap-1">
        <p className="text-sm text-muted-foreground">{o.empresa.nome}</p>
        <h1 className="text-2xl font-semibold">Orçamento do seu motor, {o.cliente}</h1>
        <p className="text-sm text-muted-foreground">
          {numeroOs(o.numero)} · {o.motor}
          {o.enviado_em ? ` · enviado em ${dataBr(o.enviado_em)}` : ""}
        </p>
      </header>

      {o.situacao === "aprovado" ? (
        <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm" data-testid="situacao-orcamento">
          Orçamento aprovado em {dataBr(o.aprovado_em, true)}
          {o.aprovado_por ? ` por ${o.aprovado_por}` : ""}. Obrigado! Acompanhe o serviço{" "}
          <Link href={`/p/os/${o.portal_token}`} className="font-medium underline">
            por este link
          </Link>
          .
        </p>
      ) : o.situacao === "recusado" ? (
        <p className="rounded-lg border p-4 text-sm" data-testid="situacao-orcamento">
          Você recusou este orçamento. A retífica vai entrar em contato. Se mudou de ideia, ainda pode aprovar abaixo.
        </p>
      ) : o.situacao === "encerrado" ? (
        <p className="rounded-lg border p-4 text-sm" data-testid="situacao-orcamento">
          Este orçamento foi encerrado sem autorização. Para retomar o serviço, fale com a retífica.
        </p>
      ) : o.situacao === "vencido" ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm" data-testid="situacao-orcamento">
          Este orçamento venceu em {dataBr(orc.validade)}. Fale com a retífica para receber os valores atualizados.
        </p>
      ) : o.situacao === "em_revisao" ? (
        <p className="rounded-lg border p-4 text-sm" data-testid="situacao-orcamento">
          A retífica está revisando este orçamento. Você vai receber um novo link em breve.
        </p>
      ) : null}

      {o.analise?.diagnostico ? (
        <section className="grid gap-1 rounded-lg border p-4" aria-label="Análise Dimensional e Diagnóstico">
          <h2 className="text-base font-medium">Análise Dimensional e Diagnóstico</h2>
          <p className="text-sm whitespace-pre-line">{o.analise.diagnostico}</p>
          {o.analise.recomendacoes ? (
            <p className="text-sm whitespace-pre-line text-muted-foreground">{o.analise.recomendacoes}</p>
          ) : null}
        </section>
      ) : null}

      <Tabela titulo="Serviços" itens={servicos} />
      <Tabela titulo="Peças" itens={pecas} />
      <Tabela titulo="Peças que você trouxe (sem cobrança)" itens={pecasCliente} semValor />

      <section className="grid gap-1 rounded-lg border p-4 text-sm" aria-label="Total">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Serviços</span>
          <span>{moeda(orc.servicos)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Peças</span>
          <span>{moeda(orc.pecas)}</span>
        </div>
        {Number(orc.desconto) > 0 ? (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Desconto</span>
            <span>− {moeda(orc.desconto)}</span>
          </div>
        ) : null}
        <div className="mt-1 flex justify-between border-t pt-2 text-lg font-semibold">
          <span>Total</span>
          <span data-testid="total-publico">{moeda(orc.total)}</span>
        </div>
        {orc.prazo_dias ? (
          <p className="text-muted-foreground">Prazo de execução: {orc.prazo_dias} dias após a aprovação.</p>
        ) : null}
        {orc.validade ? <p className="text-muted-foreground">Válido até {dataBr(orc.validade)}.</p> : null}
        {orc.condicoes ? <p className="whitespace-pre-line">{orc.condicoes}</p> : null}
      </section>

      {o.situacao === "aguardando" || o.situacao === "recusado" ? (
        <section className="grid gap-3 rounded-lg border p-4" aria-label="Aprovação">
          <h2 className="text-base font-medium">Aprovar o orçamento</h2>
          {Number(o.sem_autorizacao?.total) > 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="sem-autorizacao">
              Se você não aprovar, paga só o que já foi feito: {o.sem_autorizacao!.itens.map((i) => i.descricao).join(" e ")},{" "}
              {moeda(o.sem_autorizacao!.total)}.
            </p>
          ) : null}
          <Resposta token={token} total={moeda(orc.total)} podeRecusar={o.situacao === "aguardando"} />
        </section>
      ) : null}

      <footer className="border-t pt-4 text-sm text-muted-foreground">
        Dúvidas? Fale com {o.empresa.nome}
        {o.empresa.telefone ? ` pelo ${o.empresa.telefone}` : ""}
        {o.empresa.email ? ` ou ${o.empresa.email}` : ""}.
      </footer>
    </main>
  );
}
