import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, Plus } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { podeMovimentar } from "@/lib/estoque";
import { moeda, quantidadeBr } from "@/lib/vendas";

export const metadata: Metadata = { title: "Estoque" };

const POR_PAGINA = 30;
const FILTROS = { todas: "Todas as peças", minimo: "Abaixo do mínimo", comprar: "A comprar (reservado > saldo)", inativas: "Inativas" } as const;
type Filtro = keyof typeof FILTROS;

type Filtros = { q: string; filtro: Filtro; pagina: number };

function lerFiltros(sp: Record<string, string | string[] | undefined>): Filtros {
  const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const f = um(sp.filtro);
  const pagina = Number.parseInt(um(sp.pagina), 10);
  return {
    q: um(sp.q).trim().slice(0, 80),
    filtro: f in FILTROS ? (f as Filtro) : "todas",
    pagina: Number.isFinite(pagina) && pagina > 1 ? pagina : 1,
  };
}

export default async function EstoquePage(props: PageProps<"/estoque">) {
  const filtros = lerFiltros(await props.searchParams);
  const ctx = await requireEmpresa();
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Estoque</h1>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/estoque/notas">
              <FileUp aria-hidden className="size-4" />
              Notas de entrada
            </Link>
          </Button>
          {podeMovimentar(ctx.papel) ? (
            <Button asChild>
              <Link href="/estoque/pecas/nova">
                <Plus aria-hidden className="size-4" />
                Nova peça
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <Suspense fallback={null}>
        <Resumo />
      </Suspense>

      <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-center" role="search">
        <Input name="q" defaultValue={filtros.q} placeholder="Buscar por descrição, código, fabricante ou aplicação" aria-label="Buscar peças" />
        <NativeSelect name="filtro" defaultValue={filtros.filtro} aria-label="Filtro" className="sm:w-64">
          {Object.entries(FILTROS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          Buscar
        </Button>
      </form>

      <Suspense key={JSON.stringify(filtros)} fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
        <Lista filtros={filtros} />
      </Suspense>
    </div>
  );
}

async function Resumo() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("indicadores_estoque");
  const r = (data ?? {}) as { pecas?: number; valor_estoque?: number; abaixo_minimo?: number; a_comprar?: number };
  const cards = [
    { label: "Peças ativas", valor: String(r.pecas ?? 0), href: "/estoque" },
    { label: "Valor em estoque (custo)", valor: moeda(r.valor_estoque ?? 0), href: "/estoque" },
    { label: "Abaixo do mínimo", valor: String(r.abaixo_minimo ?? 0), href: "/estoque?filtro=minimo", alerta: (r.abaixo_minimo ?? 0) > 0 },
    { label: "A comprar para OS", valor: String(r.a_comprar ?? 0), href: "/estoque?filtro=comprar", alerta: (r.a_comprar ?? 0) > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((c) => (
        <Link key={c.label} href={c.href} className="rounded-md border p-3 hover:bg-muted/30">
          <div className="text-xs text-muted-foreground">{c.label}</div>
          <div className={cn("text-xl font-semibold", c.alerta && "text-amber-700 dark:text-amber-400")}>{c.valor}</div>
        </Link>
      ))}
    </div>
  );
}

function termoSeguro(q: string) {
  return q.replace(/[,()*%\\:"]/g, " ").replace(/\s+/g, " ").trim();
}

async function Lista({ filtros }: { filtros: Filtros }) {
  await requireEmpresa();
  const supabase = await createClient();

  let query = supabase
    .from("pecas_estoque")
    .select("id, codigo, descricao, fabricante, unidade, localizacao, saldo, reservado, disponivel, estoque_minimo, custo_medio, preco_venda, ativo, abaixo_minimo, a_comprar", {
      count: "exact",
    })
    .order("descricao")
    .range((filtros.pagina - 1) * POR_PAGINA, filtros.pagina * POR_PAGINA - 1);

  if (filtros.filtro === "inativas") query = query.eq("ativo", false);
  else query = query.eq("ativo", true);
  if (filtros.filtro === "minimo") query = query.eq("abaixo_minimo", true);
  if (filtros.filtro === "comprar") query = query.eq("a_comprar", true);

  const termo = termoSeguro(filtros.q);
  if (termo) {
    const semAcento = termo.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    query = query.like("busca", `%${semAcento}%`);
  }

  const { data: pecas, count, error } = await query;
  if (error) return <p className="text-sm text-destructive">Não foi possível carregar o estoque.</p>;

  if (!pecas?.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          {termo || filtros.filtro !== "todas"
            ? "Nenhuma peça encontrada com esses filtros."
            : "Nenhuma peça cadastrada ainda. Cadastre uma peça ou importe o XML de uma nota de compra."}
        </CardContent>
      </Card>
    );
  }

  const total = count ?? pecas.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const link = (pagina: number) => {
    const p = new URLSearchParams();
    if (filtros.q) p.set("q", filtros.q);
    if (filtros.filtro !== "todas") p.set("filtro", filtros.filtro);
    if (pagina > 1) p.set("pagina", String(pagina));
    const s = p.toString();
    return s ? `/estoque?${s}` : "/estoque";
  };

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Peça</th>
              <th className="px-3 py-2 text-right font-medium">Saldo</th>
              <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Reservado</th>
              <th className="px-3 py-2 text-right font-medium">Disponível</th>
              <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Custo médio</th>
              <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Preço</th>
            </tr>
          </thead>
          <tbody>
            {pecas.map((p) => (
              <tr key={p.id} className="border-t hover:bg-muted/30">
                <td className="px-3 py-2">
                  <Link href={`/estoque/pecas/${p.id}`} className="font-medium hover:underline">
                    {p.descricao}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {p.codigo}
                    {p.fabricante ? ` · ${p.fabricante}` : ""}
                    {p.localizacao ? ` · ${p.localizacao}` : ""}
                  </div>
                  {p.a_comprar ? (
                    <Badge variant="destructive" className="mt-1">
                      A comprar
                    </Badge>
                  ) : p.abaixo_minimo ? (
                    <Badge variant="outline" className="mt-1 border-amber-500 text-amber-700 dark:text-amber-400">
                      Abaixo do mínimo
                    </Badge>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {quantidadeBr(p.saldo)} {p.unidade}
                </td>
                <td className="hidden px-3 py-2 text-right whitespace-nowrap text-muted-foreground sm:table-cell">
                  {Number(p.reservado) ? quantidadeBr(p.reservado) : "—"}
                </td>
                <td className={cn("px-3 py-2 text-right font-medium whitespace-nowrap", Number(p.disponivel) < 0 && "text-destructive")}>
                  {quantidadeBr(p.disponivel)}
                </td>
                <td className="hidden px-3 py-2 text-right whitespace-nowrap md:table-cell">{moeda(p.custo_medio)}</td>
                <td className="hidden px-3 py-2 text-right whitespace-nowrap md:table-cell">
                  {p.preco_venda !== null ? moeda(p.preco_venda) : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {total} {total === 1 ? "peça" : "peças"}
        </span>
        {paginas > 1 ? (
          <nav aria-label="Paginação" className="flex items-center gap-2">
            {filtros.pagina > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={link(filtros.pagina - 1)}>Anterior</Link>
              </Button>
            ) : null}
            <span>
              Página {filtros.pagina} de {paginas}
            </span>
            {filtros.pagina < paginas ? (
              <Button asChild variant="outline" size="sm">
                <Link href={link(filtros.pagina + 1)}>Próxima</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}
