import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, Plus } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { dataBr } from "@/lib/os";
import { hojeSp, moeda } from "@/lib/vendas";
import {
  CATEGORIAS,
  PAPEIS_VER_FINANCEIRO,
  podeMexer,
  podeVerPagar,
  SITUACAO_COR,
  situacaoLabel,
  situacaoLancamento,
  type TipoLancamento,
} from "@/lib/financeiro";

export const metadata: Metadata = { title: "Financeiro" };

const POR_PAGINA = 30;
const SITUACOES = { abertas: "Em aberto", atrasadas: "Atrasadas", pagas: "Pagas", todas: "Todas" } as const;
type Situacao = keyof typeof SITUACOES;
type Filtros = { tipo: TipoLancamento; situacao: Situacao; q: string; mes: string; pagina: number };

function lerFiltros(sp: Record<string, string | string[] | undefined>, verPagar: boolean): Filtros {
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const situacao = um(sp.situacao);
  const pagina = Number.parseInt(um(sp.pagina), 10);
  return {
    tipo: verPagar && um(sp.tipo) === "pagar" ? "pagar" : "receber",
    situacao: situacao in SITUACOES ? (situacao as Situacao) : "abertas",
    q: um(sp.q).trim().slice(0, 80),
    mes: /^20\d{2}-(0[1-9]|1[0-2])$/.test(um(sp.mes)) ? um(sp.mes) : "",
    pagina: Number.isFinite(pagina) && pagina > 1 ? pagina : 1,
  };
}

function limitesDoMes(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { inicio: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

function endereco(f: Filtros, muda: Partial<Filtros>) {
  const n = { ...f, pagina: 1, ...muda };
  const p = new URLSearchParams();
  if (n.tipo === "pagar") p.set("tipo", "pagar");
  if (n.situacao !== "abertas") p.set("situacao", n.situacao);
  if (n.q) p.set("q", n.q);
  if (n.mes) p.set("mes", n.mes);
  if (n.pagina > 1) p.set("pagina", String(n.pagina));
  const s = p.toString();
  return s ? `/financeiro?${s}` : "/financeiro";
}

export default async function FinanceiroPage(props: PageProps<"/financeiro">) {
  const ctx = await requireEmpresa(PAPEIS_VER_FINANCEIRO);
  const verPagar = podeVerPagar(ctx.papel);
  const f = lerFiltros(await props.searchParams, verPagar);
  const abas = (verPagar ? ["receber", "pagar"] : ["receber"]) as TipoLancamento[];

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Financeiro</h1>
        <div className="flex flex-wrap gap-2">
          {verPagar ? (
            <Button asChild variant="outline">
              <Link href="/financeiro/conciliacao">
                <Landmark aria-hidden className="size-4" />
                Conciliação bancária
              </Link>
            </Button>
          ) : null}
          {podeMexer(ctx.papel, f.tipo) ? (
            <Button asChild>
              <Link href={`/financeiro/novo?tipo=${f.tipo}`}>
                <Plus aria-hidden className="size-4" />
                {f.tipo === "receber" ? "Nova conta a receber" : "Nova conta a pagar"}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <Suspense fallback={null}>
        <Resumo mes={f.mes || hojeSp().slice(0, 7)} verPagar={verPagar} />
      </Suspense>

      <nav aria-label="Tipo de conta" className="flex gap-1 border-b">
        {abas.map((t) => (
          <Link
            key={t}
            href={endereco(f, { tipo: t })}
            aria-current={f.tipo === t ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 border-transparent px-4 py-2 text-sm text-muted-foreground hover:text-foreground",
              f.tipo === t && "border-primary font-medium text-foreground",
            )}
          >
            {t === "receber" ? "A receber" : "A pagar"}
          </Link>
        ))}
      </nav>

      <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center" role="search">
        {f.tipo === "pagar" ? <input type="hidden" name="tipo" value="pagar" /> : null}
        <Input
          name="q"
          defaultValue={f.q}
          placeholder={f.tipo === "receber" ? "Buscar por OS, descrição ou cliente" : "Buscar por nota, descrição ou fornecedor"}
          aria-label="Buscar contas"
        />
        <NativeSelect name="situacao" defaultValue={f.situacao} aria-label="Situação" className="sm:w-40">
          {Object.entries(SITUACOES).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
        <Input type="month" name="mes" defaultValue={f.mes} aria-label="Mês" className="sm:w-44" />
        <Button type="submit" variant="secondary">
          Filtrar
        </Button>
      </form>

      <Suspense key={JSON.stringify(f)} fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
        <Lista f={f} />
      </Suspense>
    </div>
  );
}

async function Resumo({ mes, verPagar }: { mes: string; verPagar: boolean }) {
  const supabase = await createClient();
  const { inicio, fim } = limitesDoMes(mes);
  const { data, error } = await supabase.rpc("indicadores_financeiro", { p_inicio: inicio, p_fim: fim });
  if (error || !data) return <p className="text-sm text-destructive">Não foi possível carregar o resumo.</p>;
  const r = data as Record<
    "recebido" | "pago" | "taxas" | "a_receber" | "a_pagar" | "receber_atrasado" | "pagar_atrasado",
    number
  >;
  const nomeMes = new Date(`${inicio}T12:00:00Z`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
  const saldo = r.recebido - r.taxas - r.pago;
  const cards: { id: string; label: string; valor: number; nota?: string; alerta?: boolean }[] = [
    { id: "recebido", label: "Recebido", valor: r.recebido, nota: r.taxas > 0 ? `${moeda(r.taxas)} de taxas da cobrança` : undefined },
    ...(verPagar
      ? [
          { id: "pago", label: "Pago", valor: r.pago },
          { id: "saldo", label: "Saldo do mês", valor: saldo, nota: "recebido − taxas − pago", alerta: saldo < 0 },
        ]
      : []),
    {
      id: "a-receber",
      label: "Ainda a receber",
      valor: r.a_receber,
      nota: r.receber_atrasado > 0 ? `${moeda(r.receber_atrasado)} em atraso no total` : undefined,
    },
    ...(verPagar
      ? [
          {
            id: "a-pagar",
            label: "Ainda a pagar",
            valor: r.a_pagar,
            nota: r.pagar_atrasado > 0 ? `${moeda(r.pagar_atrasado)} em atraso no total` : undefined,
          },
        ]
      : []),
  ];
  return (
    <section aria-label={`Resumo de ${nomeMes}`} className="grid gap-2">
      <h2 className="text-sm font-medium text-muted-foreground first-letter:uppercase">{nomeMes}</h2>
      <div className={cn("grid grid-cols-2 gap-3", verPagar ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
        {cards.map((c) => (
          <div key={c.id} className="rounded-md border p-3" data-testid={`resumo-${c.id}`}>
            <div className="text-xs text-muted-foreground">{c.label}</div>
            <div className={cn("text-xl font-semibold", c.alerta && "text-destructive")}>{moeda(c.valor)}</div>
            {c.nota ? <div className="text-xs text-muted-foreground">{c.nota}</div> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

async function Lista({ f }: { f: Filtros }) {
  const supabase = await createClient();
  const hoje = hojeSp();
  const pagas = f.situacao === "pagas";
  let query = supabase
    .from("lancamentos")
    .select(
      `id, tipo, descricao, categoria, valor, valor_pago, vencimento, status, parcela, parcelas, pago_em,
       clientes(nome), fornecedores(nome, nome_fantasia)`,
      { count: "exact" },
    )
    .eq("tipo", f.tipo)
    .order(pagas ? "pago_em" : "vencimento", { ascending: !pagas })
    .order("created_at")
    .order("id")
    .range((f.pagina - 1) * POR_PAGINA, f.pagina * POR_PAGINA - 1);

  if (f.situacao === "abertas") query = query.eq("status", "aberto");
  if (f.situacao === "atrasadas") query = query.eq("status", "aberto").lt("vencimento", hoje);
  if (pagas) query = query.eq("status", "pago");
  if (f.mes) {
    const { inicio, fim } = limitesDoMes(f.mes);
    const coluna = pagas ? "pago_em" : "vencimento";
    query = query.gte(coluna, inicio).lte(coluna, fim);
  }
  const termo = f.q
    .replace(/[,()*%_\\:"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  if (termo) query = query.like("busca", `%${termo}%`);

  const { data: contas, count, error } = await query;
  if (error) return <p className="text-sm text-destructive">Não foi possível carregar as contas.</p>;
  if (!contas?.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {termo || f.mes || f.situacao !== "abertas"
            ? "Nenhuma conta encontrada com esses filtros."
            : f.tipo === "receber"
              ? "Nada a receber. A conta aparece aqui quando o cliente aprova o orçamento da OS."
              : "Nada a pagar. As contas aparecem aqui quando uma nota de compra é lançada no estoque."}
        </CardContent>
      </Card>
    );
  }
  const total = count ?? contas.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Conta</th>
              <th className="px-3 py-2 font-medium">{pagas ? "Pago em" : "Vencimento"}</th>
              <th className="hidden px-3 py-2 font-medium sm:table-cell">Situação</th>
              <th className="px-3 py-2 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody>
            {contas.map((c) => {
              const s = situacaoLancamento(c.status, c.vencimento, hoje);
              const cliente = c.clientes as unknown as { nome: string } | null;
              const fornecedor = c.fornecedores as unknown as { nome: string; nome_fantasia: string | null } | null;
              const quem = cliente?.nome ?? fornecedor?.nome_fantasia ?? fornecedor?.nome;
              const etiqueta = (
                <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", SITUACAO_COR[s])}>
                  {situacaoLabel(s, f.tipo)}
                </span>
              );
              return (
                <tr key={c.id} className="border-t hover:bg-muted/30">
                  <td className="px-3 py-2">
                    <Link href={`/financeiro/${c.id}`} className="font-medium hover:underline">
                      {c.descricao}
                      {c.parcelas > 1 ? ` (${c.parcela}/${c.parcelas})` : ""}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {[quem, CATEGORIAS[f.tipo][c.categoria]].filter(Boolean).join(" · ")}
                    </div>
                    <div className="mt-1 sm:hidden">{etiqueta}</div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{dataBr(pagas ? c.pago_em : c.vencimento)}</td>
                  <td className="hidden px-3 py-2 sm:table-cell">{etiqueta}</td>
                  <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{moeda(c.valor_pago ?? c.valor)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {total} {total === 1 ? "conta" : "contas"}
        </span>
        {paginas > 1 ? (
          <nav aria-label="Paginação" className="flex items-center gap-2">
            {f.pagina > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={endereco(f, { pagina: f.pagina - 1 })}>Anterior</Link>
              </Button>
            ) : null}
            <span>
              Página {f.pagina} de {paginas}
            </span>
            {f.pagina < paginas ? (
              <Button asChild variant="outline" size="sm">
                <Link href={endereco(f, { pagina: f.pagina + 1 })}>Próxima</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
