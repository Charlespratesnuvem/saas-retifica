import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { mensagemDeErro } from "@/lib/actions";
import { STATUS_OS, STATUS_OS_LABEL, dataBr } from "@/lib/os";
import {
  PAPEIS_ASSISTENTE,
  avisoCertificado,
  gruposDePendencias,
  indicadoresDeAgora,
  indicadoresDoPeriodo,
  maisDias,
  type Indicador,
  type Relatorio,
} from "@/lib/relatorio";
import { hojeSp } from "@/lib/vendas";
import { Imprimir } from "./imprimir";

export const metadata: Metadata = { title: "Relatórios" };

const dataValida = (v: string | string[] | undefined) =>
  typeof v === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null;

function atalhos(hoje: string) {
  const mes = `${hoje.slice(0, 7)}-01`;
  const fimAnterior = maisDias(mes, -1);
  return [
    { label: "Hoje", inicio: hoje, fim: hoje },
    { label: "7 dias", inicio: maisDias(hoje, -6), fim: hoje },
    { label: "Este mês", inicio: mes, fim: hoje },
    { label: "Mês anterior", inicio: `${fimAnterior.slice(0, 7)}-01`, fim: fimAnterior },
  ];
}

export default async function RelatoriosPage(props: PageProps<"/relatorios">) {
  const ctx = await requireEmpresa(PAPEIS_ASSISTENTE);
  const sp = await props.searchParams;
  const hoje = hojeSp();
  const inicio = dataValida(sp.inicio) ?? `${hoje.slice(0, 7)}-01`;
  const fim = dataValida(sp.fim) ?? hoje;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("relatorio_geral", { p_inicio: inicio, p_fim: fim });
  const r = data as Relatorio | null;

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Relatórios</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.empresa.nome_fantasia} · {inicio === fim ? dataBr(inicio) : `${dataBr(inicio)} a ${dataBr(fim)}`}
          </p>
        </div>
        <Imprimir />
      </div>

      <div className="grid gap-3 print:hidden">
        <nav aria-label="Período" className="flex flex-wrap gap-2">
          {atalhos(hoje).map((a) => {
            const ativo = a.inicio === inicio && a.fim === fim;
            return (
              <Button key={a.label} asChild size="sm" variant={ativo ? "default" : "outline"}>
                <Link href={`/relatorios?inicio=${a.inicio}&fim=${a.fim}`} aria-current={ativo ? "page" : undefined}>
                  {a.label}
                </Link>
              </Button>
            );
          })}
        </nav>
        <form key={`${inicio}${fim}`} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm">
            De
            <Input type="date" name="inicio" defaultValue={inicio} className="w-40" />
          </label>
          <label className="grid gap-1 text-sm">
            Até
            <Input type="date" name="fim" defaultValue={fim} className="w-40" />
          </label>
          <Button type="submit" variant="secondary">
            Atualizar
          </Button>
        </form>
      </div>

      {error || !r ? <p className="text-sm text-destructive">{mensagemDeErro(error)}</p> : <Conteudo r={r} />}
    </div>
  );
}

function Conteudo({ r }: { r: Relatorio }) {
  const aviso = avisoCertificado(r);
  const pendencias = gruposDePendencias(r);
  const situacoes = STATUS_OS.filter((s) => r.operacao.por_situacao[s]);
  return (
    <>
      {aviso ? (
        <p role="status" className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          {aviso}
        </p>
      ) : null}
      <Indicadores titulo="No período" itens={indicadoresDoPeriodo(r)} />
      <Indicadores titulo="Agora" itens={indicadoresDeAgora(r)} />
      {situacoes.length ? (
        <p className="text-sm text-muted-foreground">
          OS em andamento: {situacoes.map((s) => `${r.operacao.por_situacao[s]} em ${STATUS_OS_LABEL[s].toLowerCase()}`).join(", ")}.
        </p>
      ) : null}
      <section className="grid gap-3" aria-label="Para resolver">
        <h2 className="text-lg font-semibold">Para resolver</h2>
        {pendencias.length === 0 ? <p className="text-sm text-muted-foreground">Nada pendente. Tudo em dia.</p> : null}
        <div className="grid items-start gap-4 md:grid-cols-2">
          {pendencias.map((g) => (
            <Card key={g.id} data-testid={`pendencia-${g.id}`} className="break-inside-avoid">
              <CardHeader className="p-4 pb-2">
                <CardTitle className="text-base leading-snug">
                  {g.titulo}: {g.total}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <ul className="grid gap-2 text-sm">
                  {g.itens.map((i) => (
                    <li key={i.id}>
                      <Link href={i.href} className="hover:underline">
                        {i.texto}
                      </Link>
                    </li>
                  ))}
                  {g.total > g.itens.length ? (
                    <li>
                      <Link href={g.verTodos} className="font-medium underline">
                        Ver todos
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}

function Indicadores({ titulo, itens }: { titulo: string; itens: Indicador[] }) {
  return (
    <section className="grid gap-2" aria-label={titulo}>
      <h2 className="text-lg font-semibold">{titulo}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {itens.map((i) => (
          <div key={i.id} className="rounded-md border p-3" data-testid={`rel-${i.id}`}>
            <div className="text-xs text-muted-foreground">{i.label}</div>
            <div className={cn("text-lg font-semibold sm:text-xl", i.alerta && "text-destructive")}>{i.valor}</div>
            {i.nota ? <div className="text-xs text-muted-foreground">{i.nota}</div> : null}
          </div>
        ))}
      </div>
    </section>
  );
}
