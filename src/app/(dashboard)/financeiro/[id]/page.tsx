import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dataBr, numeroOs } from "@/lib/os";
import { hojeSp, moeda } from "@/lib/vendas";
import { uuidSchema } from "@/lib/validation/schemas";
import {
  CATEGORIAS,
  COBRANCA_ABERTA,
  FORMA_LABEL,
  PAPEIS_VER_FINANCEIRO,
  podeFinanceiro,
  podeMexer,
  SITUACAO_COR,
  situacaoLabel,
  situacaoLancamento,
  type FormaPagamento,
  type StatusCobranca,
  type TipoLancamento,
} from "@/lib/financeiro";
import { ComMotivo, Editar, Parcelar, RegistrarPagamento } from "./acoes-conta";
import { Cobranca, type CobrancaLinha } from "./cobranca";

export const metadata: Metadata = { title: "Conta" };

export default async function ContaPage(props: PageProps<"/financeiro/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa(PAPEIS_VER_FINANCEIRO);
  const supabase = await createClient();
  const [{ data: c }, { data: cobrancas }, { data: integracao }] = await Promise.all([
    supabase
      .from("lancamentos")
      .select(
        `id, tipo, origem, descricao, categoria, valor, valor_pago, vencimento, status, parcela, parcelas, grupo_id, pago_em,
         forma_pagamento, cobranca_id, observacao, motivo_cancelamento, os_id, nota_entrada_id,
         clientes(id, nome, whatsapp), fornecedores(nome, nome_fantasia), ordens_servico!lancamentos_tenant_id_os_id_fkey(id, numero),
         custo_os:ordens_servico!lancamentos_tenant_id_custo_os_id_fkey(id, numero), notas_entrada(id, numero),
         extrato_vinculos(extrato_linhas(data, descricao, contas_bancarias(nome)))`,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("cobrancas")
      .select("id, metodo, status, valor, vencimento, link_pagamento, link_boleto, pago_em, alerta, erro, created_at")
      .eq("lancamento_id", id)
      .order("created_at", { ascending: false }),
    supabase.from("integracoes_cobranca").select("ambiente").eq("ativo", true).maybeSingle(),
  ]);
  if (!c) notFound();

  const { data: irmas } =
    c.parcelas > 1
      ? await supabase
          .from("lancamentos")
          .select("id, parcela, parcelas, valor, valor_pago, vencimento, status")
          .eq("grupo_id", c.grupo_id)
          .order("parcela")
          .order("created_at")
      : { data: [] };

  const tipo = c.tipo as TipoLancamento;
  const hoje = hojeSp();
  const situacao = situacaoLancamento(c.status, c.vencimento, hoje);
  const cliente = c.clientes as unknown as { id: string; nome: string; whatsapp: string | null } | null;
  const fornecedor = c.fornecedores as unknown as { nome: string; nome_fantasia: string | null } | null;
  const os = c.ordens_servico as unknown as { id: string; numero: number } | null;
  const custoOs = c.custo_os as unknown as { id: string; numero: number } | null;
  const nota = c.notas_entrada as unknown as { id: string; numero: number } | null;
  // Uma conta tem no máximo um movimento; a API devolve objeto ou lista.
  const vinculo = [c.extrato_vinculos].flat()[0] as unknown as
    | { extrato_linhas: { data: string; descricao: string; contas_bancarias: { nome: string } } | null }
    | null
    | undefined;
  const extrato = vinculo?.extrato_linhas;
  const linhas = (cobrancas ?? []) as CobrancaLinha[];
  const temCobranca = linhas.some((l) => COBRANCA_ABERTA.includes(l.status as StatusCobranca));
  const mexe = podeMexer(ctx.papel, tipo);
  const livre = c.status === "aberto" && !temCobranca;
  const valor = Number(c.valor);
  const titulo = `${c.descricao}${c.parcelas > 1 ? ` (${c.parcela}/${c.parcelas})` : ""}`;

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={tipo === "pagar" ? "/financeiro?tipo=pagar" : "/financeiro"} className="text-sm text-muted-foreground hover:underline">
          ← Financeiro
        </Link>
        <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold">
          {titulo}
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", SITUACAO_COR[situacao])} data-testid="situacao-conta">
            {situacaoLabel(situacao, tipo)}
          </span>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {tipo === "receber" ? "Conta a receber" : "Conta a pagar"} · {CATEGORIAS[tipo][c.categoria]}
        </p>
      </div>

      <Card>
        <CardContent className="grid gap-4 pt-6 text-sm sm:grid-cols-3">
          <Dado rotulo="Valor">
            <span className="text-xl font-semibold">{moeda(valor)}</span>
          </Dado>
          <Dado rotulo="Vencimento">{dataBr(c.vencimento)}</Dado>
          {cliente ? (
            <Dado rotulo="Cliente">
              <Link href={`/clientes/${cliente.id}`} className="hover:underline">
                {cliente.nome}
              </Link>
            </Dado>
          ) : fornecedor ? (
            <Dado rotulo="Fornecedor">{fornecedor.nome_fantasia ?? fornecedor.nome}</Dado>
          ) : null}
          {c.status === "pago" ? (
            <>
              <Dado rotulo={tipo === "receber" ? "Valor recebido" : "Valor pago"}>
                {moeda(c.valor_pago)}
                {Number(c.valor_pago) !== valor ? (
                  <span className="text-muted-foreground">
                    {Number(c.valor_pago) > valor ? " (com juros ou acréscimo)" : " (com desconto)"}
                  </span>
                ) : null}
              </Dado>
              <Dado rotulo="Pago em">{dataBr(c.pago_em)}</Dado>
              <Dado rotulo="Forma">
                {FORMA_LABEL[c.forma_pagamento as FormaPagamento]}
                {c.cobranca_id ? " · baixa automática" : ""}
              </Dado>
            </>
          ) : null}
          {extrato ? (
            <Dado rotulo="Conferido no extrato">
              {dataBr(extrato.data)} · {extrato.contas_bancarias.nome}
              <span className="block text-xs text-muted-foreground">{extrato.descricao}</span>
            </Dado>
          ) : null}
          {os ? (
            <Dado rotulo="Origem">
              <Link href={`/os/${os.id}`} className="hover:underline">
                {numeroOs(os.numero)}
              </Link>
            </Dado>
          ) : null}
          {custoOs ? (
            <Dado rotulo="Custo da">
              <Link href={`/os/${custoOs.id}`} className="hover:underline">
                {numeroOs(custoOs.numero)}
              </Link>
            </Dado>
          ) : null}
          {nota ? (
            <Dado rotulo="Origem">
              <Link href={`/estoque/notas/${nota.id}`} className="hover:underline">
                Nota de compra {nota.numero}
              </Link>
            </Dado>
          ) : null}
          {c.motivo_cancelamento ? <Dado rotulo="Motivo do cancelamento">{c.motivo_cancelamento}</Dado> : null}
          {c.observacao ? (
            <div className="sm:col-span-3">
              <Dado rotulo="Observação">
                <span className="whitespace-pre-line">{c.observacao}</span>
              </Dado>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {tipo === "receber" && (c.status === "aberto" || linhas.length) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cobrança online</CardTitle>
            <CardDescription>Pix, boleto ou cartão por um link. Quando o cliente paga, a conta recebe baixa sozinha.</CardDescription>
          </CardHeader>
          <CardContent>
            <Cobranca
              lancamentoId={c.id}
              titulo={titulo}
              cobrancas={linhas}
              podeCobrar={mexe && c.status === "aberto"}
              podeMexer={mexe}
              temCliente={cliente !== null}
              whatsapp={cliente?.whatsapp ?? null}
              conectado={integracao !== null}
              ambienteTeste={integracao?.ambiente === "teste"}
              podeConectar={ctx.papel === "owner" || ctx.papel === "admin"}
              vencimentoSugerido={c.vencimento < hoje ? hoje : c.vencimento}
              hoje={hoje}
            />
          </CardContent>
        </Card>
      ) : null}

      {mexe && livre ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tipo === "receber" ? "Registrar recebimento" : "Registrar pagamento"}</CardTitle>
              <CardDescription>
                {tipo === "receber" ? "Para o que foi pago fora da cobrança online." : "Quando a conta for paga."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <RegistrarPagamento key={valor} id={c.id} valor={valor} hoje={hoje} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Parcelar</CardTitle>
              <CardDescription>Divide esta conta em entrada e parcelas mensais. O total não muda.</CardDescription>
            </CardHeader>
            <CardContent>
              <Parcelar id={c.id} vencimento={c.vencimento < hoje ? hoje : c.vencimento} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Editar</CardTitle>
              {c.origem !== "manual" ? (
                <CardDescription>
                  O valor vem {c.origem === "os" ? "do orçamento aprovado da OS" : "da nota de compra"} e não muda aqui.
                </CardDescription>
              ) : null}
            </CardHeader>
            <CardContent className="grid gap-4">
              <Editar
                key={`${valor}-${c.vencimento}`}
                tipo={tipo}
                valorFixo={c.origem !== "manual"}
                valores={{
                  id: c.id,
                  descricao: c.descricao,
                  categoria: c.categoria,
                  valor: valor.toFixed(2).replace(".", ","),
                  vencimento: c.vencimento,
                  observacao: c.observacao ?? "",
                }}
              />
              {c.origem === "manual" || podeFinanceiro(ctx.papel) ? (
                <div className="border-t pt-4">
                  <ComMotivo id={c.id} acao="cancelar" />
                </div>
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}

      {c.status === "pago" && !c.cobranca_id && podeFinanceiro(ctx.papel) ? <ComMotivo id={c.id} acao="desfazer" /> : null}

      {(irmas ?? []).length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Todas as parcelas</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {(irmas ?? []).map((i) => (
                <li key={i.id} className="flex justify-between gap-3 py-2">
                  <Link href={`/financeiro/${i.id}`} className={cn("hover:underline", i.id === c.id && "font-semibold")}>
                    {i.parcela}/{i.parcelas} · {dataBr(i.vencimento)}
                  </Link>
                  <span>
                    {situacaoLabel(situacaoLancamento(i.status, i.vencimento, hoje), tipo)} · {moeda(i.valor_pago ?? i.valor)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <span>{children}</span>
    </div>
  );
}
