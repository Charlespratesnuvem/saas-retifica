import { dataBr, type StatusOs } from "@/lib/os";
import { CANAL_AUTORIZACAO_LABEL } from "@/lib/quadro";
import { PortalLink } from "./portal-link";

export function SituacaoOrcamento({
  status,
  numero,
  whatsapp,
  url,
  enviadoEm,
  aprovadoEm,
  aprovacao,
  recusadoEm,
  recusaMotivo,
}: {
  status: StatusOs;
  numero: string;
  whatsapp: string | null;
  url: string | null;
  enviadoEm: string | null;
  aprovadoEm: string | null;
  aprovacao: { canal: string; nome?: string; ip?: string; na_entrada?: boolean } | null;
  recusadoEm: string | null;
  recusaMotivo: string | null;
}) {
  if (aprovadoEm && aprovacao && !["recebida", "em_analise", "aguardando_aprovacao", "cancelada"].includes(status)) {
    return (
      <p className="rounded-md border border-emerald-500/40 bg-emerald-500/5 px-3 py-2 text-sm" data-testid="registro-aprovacao">
        {aprovacao.canal === "link"
          ? `Aprovado pelo cliente no link em ${dataBr(aprovadoEm, true)} por ${aprovacao.nome}${aprovacao.ip ? ` (IP ${aprovacao.ip})` : ""}.`
          : aprovacao.na_entrada
            ? `Entrou já autorizado por ${aprovacao.nome} ${CANAL_AUTORIZACAO_LABEL[aprovacao.canal] ?? ""}. Liberado em ${dataBr(aprovadoEm, true)}.`
            : `Aprovação registrada ${CANAL_AUTORIZACAO_LABEL[aprovacao.canal] ?? "no balcão"} em ${dataBr(aprovadoEm, true)}${aprovacao.nome ? ` por ${aprovacao.nome}` : ""}.`}
      </p>
    );
  }
  if (status !== "aguardando_aprovacao" || !url) return null;
  return (
    <div className="grid gap-2 rounded-md border bg-muted/30 p-3">
      {recusadoEm ? (
        <p className="text-sm font-medium text-destructive">
          Cliente recusou em {dataBr(recusadoEm, true)}: {recusaMotivo}. Revise o orçamento (voltar para análise) ou
          encerre abaixo. O cliente ainda pode aprovar pelo link.
        </p>
      ) : (
        <p className="text-sm">
          Enviado em {dataBr(enviadoEm, true)}. Mande o link para o cliente aprovar sem login; a aprovação registra data, hora e
          IP.
        </p>
      )}
      <PortalLink
        url={url}
        whatsapp={whatsapp}
        numero={numero}
        rotulo="Link do orçamento"
        mensagem={`Olá! Segue o orçamento do seu motor (${numero}). Você pode ver os detalhes e aprovar por aqui: ${url}`}
      />
    </div>
  );
}
