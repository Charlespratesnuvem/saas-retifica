import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr, numeroOs } from "@/lib/os";
import { podeAjustar, podeMovimentar, TIPO_MOVIMENTO_LABEL, type Condicao } from "@/lib/estoque";
import { moeda, quantidadeBr } from "@/lib/vendas";
import { uuidSchema } from "@/lib/validation/schemas";
import type { PecaInput } from "@/lib/validation/estoque";
import { PecaForm } from "../../peca-form";
import { listarGruposFiscais } from "../grupos";
import { listarModelos } from "../modelos";
import { AjusteInventario, AtivoPeca, EntradaManual } from "./movimentar";

export const metadata: Metadata = { title: "Peça" };

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const valorBr = (v: unknown) =>
  v === null || v === undefined ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtdBr = (v: unknown) => (v === null || v === undefined ? "" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 3 }));

export default async function PecaPage(props: PageProps<"/estoque/pecas/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const { data: p } = await supabase.from("pecas_estoque").select("*").eq("id", id).maybeSingle();
  if (!p) notFound();

  const [modelos, grupos, { data: fiscal }, { data: aplicacoes }, { data: movimentos }, { data: reservas }] = await Promise.all([
    listarModelos(),
    listarGruposFiscais("peca"),
    supabase.from("pecas").select("grupo_fiscal_id, ncm_valido").eq("id", id).single(),
    supabase.from("pecas_aplicacoes").select("modelo_motor_id").eq("peca_id", id),
    supabase
      .from("estoque_movimentos")
      .select("id, tipo, quantidade, custo_unitario, saldo_apos, observacao, created_at, os_id, nota_entrada_id")
      .eq("peca_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("os_itens")
      .select("id, quantidade, ordens_servico(id, numero, status)")
      .eq("peca_id", id)
      .eq("estoque_situacao", "reservada"),
  ]);

  const valores: PecaInput = {
    codigo: txt(p.codigo),
    descricao: txt(p.descricao),
    fabricante: txt(p.fabricante),
    codigo_fabricante: txt(p.codigo_fabricante),
    aplicacao: txt(p.aplicacao),
    unidade: txt(p.unidade),
    localizacao: txt(p.localizacao),
    estoque_minimo: Number(p.estoque_minimo) ? qtdBr(p.estoque_minimo) : "",
    preco_venda: valorBr(p.preco_venda),
    preco_oficina: valorBr(p.preco_oficina),
    preco_frotista: valorBr(p.preco_frotista),
    ncm: txt(p.ncm),
    cest: txt(p.cest),
    origem: txt(p.origem),
    cfop: txt(p.cfop),
    csosn_cst: txt(p.csosn_cst),
    grupo_fiscal_id: txt(fiscal?.grupo_fiscal_id),
    gtin: txt(p.gtin),
    condicao: p.condicao as Condicao,
    peso_kg: qtdBr(p.peso_kg),
    altura_cm: qtdBr(p.altura_cm),
    largura_cm: qtdBr(p.largura_cm),
    comprimento_cm: qtdBr(p.comprimento_cm),
    modelos: (aplicacoes ?? []).map((a) => a.modelo_motor_id),
  };

  const editar = podeMovimentar(ctx.papel);
  const disponivel = Number(p.disponivel);

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/estoque" className="text-sm text-muted-foreground hover:underline">
            ← Estoque
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            {p.descricao}
            {!p.ativo ? <Badge variant="outline">Inativa</Badge> : null}
          </h1>
          <p className="text-sm text-muted-foreground">
            {p.codigo}
            {p.fabricante ? ` · ${p.fabricante}` : ""}
            {p.localizacao ? ` · ${p.localizacao}` : ""}
          </p>
        </div>
        {editar ? <AtivoPeca id={p.id} ativo={p.ativo} /> : null}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Situação do estoque">
        {[
          { label: "Saldo", valor: `${quantidadeBr(p.saldo)} ${p.unidade}` },
          { label: "Reservado para OS", valor: quantidadeBr(p.reservado) },
          { label: "Disponível", valor: quantidadeBr(p.disponivel), alerta: disponivel < 0 },
          { label: "Custo médio", valor: moeda(p.custo_medio) },
        ].map((c) => (
          <div key={c.label} className="rounded-md border p-3">
            <div className="text-xs text-muted-foreground">{c.label}</div>
            <div className={cn("text-xl font-semibold", c.alerta && "text-destructive")} data-testid={`peca-${c.label}`}>
              {c.valor}
            </div>
          </div>
        ))}
      </div>
      {disponivel < 0 ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm">
          Faltam {quantidadeBr(-disponivel)} {p.unidade} para atender as OS aprovadas. Sem saldo, a OS não pode ficar pronta.
        </p>
      ) : p.abaixo_minimo ? (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          Disponível abaixo do estoque mínimo ({quantidadeBr(p.estoque_minimo)} {p.unidade}).
        </p>
      ) : null}

      {reservas?.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Reservada para</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2 text-sm">
            {reservas.map((r) => {
              const os = r.ordens_servico as unknown as { id: string; numero: number };
              return (
                <Link key={r.id} href={`/os/${os.id}`} className="rounded-md border px-2 py-1 hover:bg-muted/30">
                  {numeroOs(os.numero)} · {quantidadeBr(r.quantidade)} {p.unidade}
                </Link>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {editar && p.ativo ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Entrada manual</CardTitle>
              <CardDescription>Para compra sem nota. Com nota, use a importação do XML.</CardDescription>
            </CardHeader>
            <CardContent>
              <EntradaManual pecaId={p.id} unidade={p.unidade} />
            </CardContent>
          </Card>
          {podeAjustar(ctx.papel) ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ajuste de inventário</CardTitle>
                <CardDescription>Informe quanto há na prateleira; a diferença é registrada.</CardDescription>
              </CardHeader>
              <CardContent>
                <AjusteInventario pecaId={p.id} unidade={p.unidade} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Movimentos</CardTitle>
          <CardDescription>Os 50 mais recentes.</CardDescription>
        </CardHeader>
        <CardContent>
          {movimentos?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Movimentos de estoque">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Data</th>
                    <th className="py-1 pr-2 font-medium">Movimento</th>
                    <th className="py-1 pr-2 text-right font-medium">Qtd.</th>
                    <th className="py-1 pr-2 text-right font-medium">Custo</th>
                    <th className="py-1 text-right font-medium">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {movimentos.map((m) => (
                    <tr key={m.id} className="border-t">
                      <td className="py-2 pr-2 whitespace-nowrap">{dataBr(m.created_at, true)}</td>
                      <td className="py-2 pr-2">
                        {TIPO_MOVIMENTO_LABEL[m.tipo] ?? m.tipo}
                        {m.observacao ? <div className="text-xs text-muted-foreground">{m.observacao}</div> : null}
                        {m.os_id ? (
                          <Link href={`/os/${m.os_id}`} className="text-xs hover:underline">
                            Ver OS
                          </Link>
                        ) : m.nota_entrada_id ? (
                          <Link href={`/estoque/notas/${m.nota_entrada_id}`} className="text-xs hover:underline">
                            Ver nota
                          </Link>
                        ) : null}
                      </td>
                      <td
                        className={cn(
                          "py-2 pr-2 text-right whitespace-nowrap",
                          Number(m.quantidade) < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400",
                        )}
                      >
                        {Number(m.quantidade) > 0 ? "+" : ""}
                        {quantidadeBr(m.quantidade)}
                      </td>
                      <td className="py-2 pr-2 text-right whitespace-nowrap">{moeda(m.custo_unitario)}</td>
                      <td className="py-2 text-right whitespace-nowrap">{quantidadeBr(m.saldo_apos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum movimento ainda.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cadastro</CardTitle>
        </CardHeader>
        <CardContent>
          {fiscal?.ncm_valido === false ? (
            <p className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
              O NCM {p.ncm} não existe na tabela oficial atual. Corrija antes de emitir a nota.
            </p>
          ) : null}
          <PecaForm id={p.id} valores={valores} modelos={modelos} grupos={grupos} podeEditar={editar} />
        </CardContent>
      </Card>
    </div>
  );
}
