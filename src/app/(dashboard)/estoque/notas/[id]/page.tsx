import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { dataBr } from "@/lib/os";
import { formatarChave, podeAjustar, podeMovimentar, SITUACAO_NOTA_LABEL } from "@/lib/estoque";
import { formatarDocumento } from "@/lib/validation/clientes";
import { moeda } from "@/lib/vendas";
import { uuidSchema } from "@/lib/validation/schemas";
import { AcoesNota, ItensNota, type ItemNota, type PecaOpcao } from "./itens-nota";

export const metadata: Metadata = { title: "Nota de entrada" };

type Duplicata = { numero: string; vencimento: string; valor: number };

export default async function NotaPage(props: PageProps<"/estoque/notas/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const { data: nota } = await supabase
    .from("notas_entrada")
    .select(
      `id, chave, numero, serie, emissao, natureza_operacao, destinatario_cnpj, status, lancada_em,
       valor_produtos, valor_frete, valor_seguro, valor_desconto, valor_outros, valor_ipi, valor_icms_st, valor_total,
       duplicatas, fornecedores(id, nome, nome_fantasia, cpf_cnpj, cidade, uf), tenants(cnpj)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!nota) notFound();

  const [{ data: itensDb }, { data: pecasDb }] = await Promise.all([
    supabase
      .from("notas_entrada_itens")
      .select("id, numero_item, codigo_produto, descricao, ncm, unidade, quantidade, custo_total, peca_id, fator_conversao, acao")
      .eq("nota_id", id)
      .order("numero_item"),
    supabase.from("pecas").select("id, codigo, descricao, unidade").eq("ativo", true).order("descricao").limit(3000),
  ]);

  const itens: ItemNota[] = (itensDb ?? []).map((i) => ({
    ...i,
    quantidade: Number(i.quantidade),
    custo_total: Number(i.custo_total),
    fator_conversao: Number(i.fator_conversao),
  }));
  const pecas: PecaOpcao[] = (pecasDb ?? []).map((p) => ({ id: p.id, nome: `${p.descricao} (${p.codigo})`, unidade: p.unidade }));
  const f = nota.fornecedores as unknown as { nome: string; nome_fantasia: string | null; cpf_cnpj: string | null; cidade: string | null; uf: string | null };
  const cnpjEmpresa = (nota.tenants as unknown as { cnpj: string | null } | null)?.cnpj ?? null;
  const outroDestinatario = !!cnpjEmpresa && !!nota.destinatario_cnpj && cnpjEmpresa !== nota.destinatario_cnpj;
  const status = nota.status as "conferencia" | "lancada";
  const pendentes = itens.filter((i) => i.acao === "estoque" && !i.peca_id).length;
  const duplicatas = (nota.duplicatas ?? []) as Duplicata[];
  const editavel = status === "conferencia" && podeMovimentar(ctx.papel);

  const totais: [string, number][] = (
    [
      ["Produtos", nota.valor_produtos],
      ["Frete", nota.valor_frete],
      ["Seguro", nota.valor_seguro],
      ["Outras despesas", nota.valor_outros],
      ["IPI", nota.valor_ipi],
      ["ICMS ST", nota.valor_icms_st],
      ["Desconto", -Number(nota.valor_desconto)],
    ] as [string, number][]
  ).filter(([, v]) => Number(v) !== 0);

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/estoque/notas" className="text-sm text-muted-foreground hover:underline">
            ← Notas de entrada
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
            NF {nota.numero}
            <Badge variant={status === "lancada" ? "secondary" : "outline"}>{SITUACAO_NOTA_LABEL[status]}</Badge>
          </h1>
          <p className="text-sm text-muted-foreground">
            {f.nome_fantasia || f.nome} · emitida em {dataBr(nota.emissao)}
            {nota.lancada_em ? ` · lançada em ${dataBr(nota.lancada_em, true)}` : ""}
          </p>
        </div>
        <AcoesNota
          notaId={nota.id}
          status={status}
          pendentes={pendentes}
          podeEstornar={podeAjustar(ctx.papel)}
          podeLancar={podeMovimentar(ctx.papel)}
        />
      </div>

      {outroDestinatario ? (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          Atenção: esta nota foi emitida para o CNPJ {formatarDocumento(nota.destinatario_cnpj!)}, que não é o da empresa.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Itens</CardTitle>
          {editavel ? (
            <p className="text-sm text-muted-foreground">
              Ligue cada item a uma peça do estoque (ou crie a peça a partir do item). Se o fornecedor vende em caixa e você controla
              por unidade, informe quantas unidades vêm em cada uma. O vínculo fica memorizado para as próximas notas.
            </p>
          ) : null}
        </CardHeader>
        <CardContent>
          <ItensNota notaId={nota.id} itens={itens} pecas={pecas} editavel={editavel} />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Valores</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-1 text-sm">
              {totais.map(([l, v]) => (
                <div key={l} className="flex justify-between">
                  <dt className="text-muted-foreground">{l}</dt>
                  <dd>{moeda(v)}</dd>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t pt-2 font-semibold">
                <dt>Total da nota</dt>
                <dd>{moeda(nota.valor_total)}</dd>
              </div>
            </dl>
            {duplicatas.length ? (
              <div className="mt-4 grid gap-1 text-sm">
                <div className="font-medium">Parcelas (vão para Contas a Pagar no módulo financeiro)</div>
                {duplicatas.map((d) => (
                  <div key={d.numero + d.vencimento} className="flex justify-between text-muted-foreground">
                    <span>
                      {d.numero} · vence {dataBr(d.vencimento)}
                    </span>
                    <span>{moeda(d.valor)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Fornecedor e nota</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <span className="font-medium">{f.nome}</span>
            {f.cpf_cnpj ? <span className="text-muted-foreground">{formatarDocumento(f.cpf_cnpj)}</span> : null}
            {f.cidade ? (
              <span className="text-muted-foreground">
                {f.cidade}
                {f.uf ? `/${f.uf}` : ""}
              </span>
            ) : null}
            <span className="mt-2 text-muted-foreground">Série {nota.serie}</span>
            {nota.natureza_operacao ? <span className="text-muted-foreground">{nota.natureza_operacao}</span> : null}
            <span className="font-mono text-xs break-all text-muted-foreground">{formatarChave(nota.chave)}</span>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
