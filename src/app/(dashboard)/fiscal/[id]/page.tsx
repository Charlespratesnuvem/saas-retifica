import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  EVENTO_LABEL,
  FINALIDADE_LABEL,
  PAPEIS_VER_FISCAL,
  podeCorrigirFiscal,
  podeEmitir,
  STATUS_NOTA_COR,
  STATUS_NOTA_LABEL,
  type StatusNota,
} from "@/lib/notas";
import { dataBr, numeroOs } from "@/lib/os";
import { formatarDocumento } from "@/lib/validation/clientes";
import { uuidSchema } from "@/lib/validation/schemas";
import { moeda, quantidadeBr } from "@/lib/vendas";
import {
  Cancelar,
  CartaCorrecao,
  Conferir,
  DadosDaNota,
  Emitir,
  Excluir,
  TributacaoItem,
  type DadosNota,
  type ItemNota,
} from "./nota-client";

export const metadata: Metadata = { title: "Nota fiscal" };

const LINK_PENDENCIA: Record<string, (c: { cliente: string }) => string | null> = {
  empresa: () => "/configuracoes/empresa",
  fiscal: () => "/configuracoes/fiscal",
  cliente: (c) => `/clientes/${c.cliente}`,
  item: () => null,
  nota: () => null,
};

export default async function NotaPage(props: PageProps<"/fiscal/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa(PAPEIS_VER_FISCAL);
  const supabase = await createClient();
  const { data: n } = await supabase
    .from("notas_fiscais")
    .select(
      `id, tipo, finalidade, status, ambiente, natureza_operacao, valor_bruto, valor_desconto, valor_total, iss_retido, forma_pagamento,
       informacoes, chave_referenciada, serie, numero, chave, protocolo, link_consulta, caminho_pdf, mensagem, autorizada_em, os_id, cliente_id,
       ordens_servico(numero), clientes(nome, cpf_cnpj)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (!n) notFound();

  const editavel = n.status === "rascunho" || n.status === "rejeitada";
  const [{ data: itens }, { data: eventos }, { data: cfg }, { data: pend }, { count: comXml }] = await Promise.all([
    supabase.from("notas_fiscais_itens").select("*").eq("nota_id", id).order("ordem"),
    supabase.from("notas_fiscais_eventos").select("id, tipo, texto, created_at").eq("nota_id", id).order("id", { ascending: false }),
    supabase.from("fiscal_config").select("ambiente").eq("tenant_id", ctx.empresa.id).maybeSingle(),
    editavel ? supabase.rpc("fiscal_pendencias", { p_nota_id: id }) : Promise.resolve({ data: null }),
    supabase.from("notas_fiscais").select("id", { count: "exact", head: true }).eq("id", id).not("xml", "is", null),
  ]);
  const pendencias = (pend ?? []) as { onde: string; texto: string }[];
  const os = n.ordens_servico as unknown as { numero: number };
  const cliente = n.clientes as unknown as { nome: string; cpf_cnpj: string };
  const status = n.status as StatusNota;
  const emite = podeEmitir(ctx.papel);
  const corrige = editavel && podeCorrigirFiscal(ctx.papel);

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/fiscal" className="text-sm text-muted-foreground hover:underline">
          ← Fiscal
        </Link>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
          {FINALIDADE_LABEL[n.finalidade]}
          {n.numero ? ` nº ${n.numero}` : ""}
          <span data-testid="situacao-nota" className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATUS_NOTA_COR[status])}>
            {STATUS_NOTA_LABEL[status]}
          </span>
          {n.ambiente === "homologacao" ? <Badge variant="outline">Teste, sem valor fiscal</Badge> : null}
        </h1>
        <p className="text-sm text-muted-foreground">
          <Link href={`/os/${n.os_id}`} className="hover:underline">
            {numeroOs(os.numero)}
          </Link>{" "}
          · {cliente.nome} · {formatarDocumento(cliente.cpf_cnpj)}
        </p>
      </div>

      {n.mensagem && status !== "autorizada" ? (
        <div
          role="status"
          className={cn(
            "rounded-md border px-3 py-2 text-sm whitespace-pre-line",
            status === "rejeitada" ? "border-destructive/40 bg-destructive/5" : "bg-muted/40",
          )}
        >
          {n.mensagem}
        </div>
      ) : null}

      {pendencias.length ? (
        <Card data-testid="pendencias">
          <CardHeader>
            <CardTitle className="text-base">Falta corrigir antes de enviar</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid list-disc gap-1 pl-5 text-sm">
              {pendencias.map((p) => {
                const link = LINK_PENDENCIA[p.onde]?.({ cliente: n.cliente_id });
                return (
                  <li key={p.texto}>
                    {link ? (
                      <Link href={link} className="underline">
                        {p.texto}
                      </Link>
                    ) : (
                      p.texto
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {emite && editavel && !pendencias.length ? (
          <Emitir id={n.id} producao={cfg?.ambiente === "producao"} reenvio={status === "rejeitada"} />
        ) : null}
        {status === "processando" ? <Conferir id={n.id} /> : null}
        {n.caminho_pdf ? (
          <Button asChild size="sm" variant="outline">
            <a href={`/fiscal/${n.id}/arquivo?tipo=pdf`} target="_blank" rel="noreferrer">
              {n.tipo === "nfe" ? "Abrir DANFE" : "Abrir DANFSE"}
            </a>
          </Button>
        ) : null}
        {comXml ? (
          <Button asChild size="sm" variant="outline">
            <a href={`/fiscal/${n.id}/arquivo?tipo=xml`}>Baixar XML</a>
          </Button>
        ) : null}
        {n.link_consulta ? (
          <Button asChild size="sm" variant="ghost">
            <a href={n.link_consulta} target="_blank" rel="noreferrer">
              Consultar no governo
            </a>
          </Button>
        ) : null}
        {emite && status === "rascunho" && !n.numero ? <Excluir id={n.id} /> : null}
      </div>

      {n.chave ? (
        <p className="text-sm break-all">
          <span className="font-medium">{n.tipo === "nfe" ? "Chave de acesso" : "Código de verificação"}:</span> {n.chave}
          {n.autorizada_em ? <span className="text-muted-foreground"> · autorizada em {dataBr(n.autorizada_em, true)}</span> : null}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Itens</CardTitle>
          <CardDescription>
            {Number(n.valor_desconto) > 0 ? `${moeda(n.valor_bruto)} menos ${moeda(n.valor_desconto)} de desconto. ` : ""}
            Total da nota: <span data-testid="total-nota">{moeda(n.valor_total)}</span>
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {(itens ?? []).map((i) => (
              <li key={i.id} className="py-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium">
                    {quantidadeBr(i.quantidade)} {i.unidade} · {i.descricao}
                  </span>
                  <span>{moeda(i.valor_bruto)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {n.tipo === "nfe"
                    ? `NCM ${i.ncm ?? "faltando"} · CFOP ${i.cfop ?? "faltando"} · CSOSN ${i.csosn ?? "faltando"}`
                    : `Código de serviço ${i.codigo_servico ?? "faltando"}`}
                </p>
                {corrige ? <TributacaoItem item={i as ItemNota} notaId={n.id} tipo={n.tipo} /> : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {corrige ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dados da nota</CardTitle>
          </CardHeader>
          <CardContent>
            <DadosDaNota n={n as unknown as DadosNota} />
          </CardContent>
        </Card>
      ) : null}

      {emite && status === "autorizada" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Corrigir ou cancelar</CardTitle>
            <CardDescription>O prazo para cancelar é definido pela SEFAZ (em geral 24 horas para NF-e) ou pela prefeitura.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            {n.tipo === "nfe" ? <CartaCorrecao id={n.id} /> : null}
            <Cancelar id={n.id} />
          </CardContent>
        </Card>
      ) : null}

      {eventos?.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Histórico</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {eventos.map((e) => (
                <li key={e.id}>
                  <span className="text-muted-foreground">{dataBr(e.created_at, true)}</span> · {EVENTO_LABEL[e.tipo] ?? e.tipo}
                  {e.texto ? <div className="whitespace-pre-line text-muted-foreground">{e.texto}</div> : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
