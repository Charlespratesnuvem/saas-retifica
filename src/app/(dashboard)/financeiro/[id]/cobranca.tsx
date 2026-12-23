"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import type { ActionResult } from "@/lib/actions";
import {
  COBRANCA_ABERTA,
  METODO_LABEL,
  METODOS_COBRANCA,
  STATUS_COBRANCA_LABEL,
  type MetodoCobranca,
  type StatusCobranca,
} from "@/lib/financeiro";
import { dataBr } from "@/lib/os";
import { linkWhatsapp, moeda } from "@/lib/vendas";
import { cancelarCobrancaOnline, cobrar, sincronizarCobranca } from "../actions";

export type CobrancaLinha = {
  id: string;
  metodo: MetodoCobranca;
  status: StatusCobranca;
  valor: number | string;
  vencimento: string;
  link_pagamento: string | null;
  link_boleto: string | null;
  pago_em: string | null;
  alerta: string | null;
  erro: string | null;
  created_at: string;
};

export function Cobranca({
  lancamentoId,
  titulo,
  cobrancas,
  podeCobrar,
  podeMexer,
  temCliente,
  whatsapp,
  conectado,
  ambienteTeste,
  podeConectar,
  vencimentoSugerido,
  hoje,
}: {
  lancamentoId: string;
  titulo: string;
  cobrancas: CobrancaLinha[];
  podeCobrar: boolean;
  podeMexer: boolean;
  temCliente: boolean;
  whatsapp: string | null;
  conectado: boolean;
  ambienteTeste: boolean;
  podeConectar: boolean;
  vencimentoSugerido: string;
  hoje: string;
}) {
  const [metodo, setMetodo] = useState<MetodoCobranca>("livre");
  const [vencimento, setVencimento] = useState(vencimentoSugerido);
  const [pendente, startTransition] = useTransition();
  const executar = (acao: () => Promise<ActionResult>) => startTransition(async () => void tratarResultado(await acao()));
  const temAberta = cobrancas.some((c) => COBRANCA_ABERTA.includes(c.status));

  return (
    <div className="grid gap-4">
      {cobrancas.map((c) => {
        const aberta = COBRANCA_ABERTA.includes(c.status);
        const paga = c.status === "confirmada" || c.status === "recebida";
        const wa =
          c.link_pagamento && aberta
            ? linkWhatsapp(whatsapp, `Olá! Segue o link para pagamento de ${titulo}, no valor de ${moeda(c.valor)}: ${c.link_pagamento}`)
            : null;
        return (
          <div key={c.id} className="grid gap-2 rounded-md border p-3 text-sm" data-testid="cobranca">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{STATUS_COBRANCA_LABEL[c.status]}</span>
              <span className="text-muted-foreground">
                {moeda(c.valor)} · {METODO_LABEL[c.metodo]} · {paga && c.pago_em ? `pago em ${dataBr(c.pago_em)}` : `vence em ${dataBr(c.vencimento)}`}
              </span>
            </div>
            {c.alerta ? (
              <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2" role="status">
                {c.alerta}
              </p>
            ) : null}
            {c.erro ? <p className="text-destructive">{c.erro}</p> : null}
            {aberta && c.link_pagamento ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  readOnly
                  value={c.link_pagamento}
                  aria-label="Link de pagamento"
                  className="min-w-0 flex-1 text-xs"
                  onFocus={(e) => e.target.select()}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(c.link_pagamento!);
                      toast.success("Link copiado.");
                    } catch {
                      toast.error("Não foi possível copiar. Selecione o link e copie.");
                    }
                  }}
                >
                  <Copy aria-hidden className="size-4" />
                  Copiar
                </Button>
                {wa ? (
                  <Button asChild size="sm">
                    <a href={wa} target="_blank" rel="noreferrer">
                      <MessageCircle aria-hidden className="size-4" />
                      Enviar no WhatsApp
                    </a>
                  </Button>
                ) : null}
                {c.link_boleto ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={c.link_boleto} target="_blank" rel="noreferrer">
                      Ver boleto
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
            {podeMexer && (aberta || paga || c.status === "contestada") ? (
              <div className="flex flex-wrap gap-2">
                {c.status === "criando" ? (
                  <Button size="sm" disabled={pendente} onClick={() => executar(() => cobrar({ lancamento_id: lancamentoId, metodo: c.metodo }))}>
                    Tentar de novo
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" disabled={pendente} onClick={() => executar(() => sincronizarCobranca({ id: c.id }))}>
                    Atualizar situação
                  </Button>
                )}
                {aberta ? (
                  <Button variant="ghost" size="sm" disabled={pendente} onClick={() => executar(() => cancelarCobrancaOnline({ id: c.id }))}>
                    Cancelar cobrança
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}

      {podeCobrar && !temAberta ? (
        !conectado ? (
          <p className="text-sm text-muted-foreground">
            Nenhum serviço de cobrança conectado.{" "}
            {podeConectar ? (
              <Link href="/configuracoes/cobranca" className="font-medium text-foreground underline underline-offset-4">
                Conectar agora
              </Link>
            ) : (
              "Peça ao dono ou ao administrador para conectar."
            )}
          </p>
        ) : !temCliente ? (
          <p className="text-sm text-muted-foreground">Esta conta não tem cliente, então não dá para cobrar online.</p>
        ) : (
          <form
            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            aria-label="Criar cobrança"
            onSubmit={(e) => {
              e.preventDefault();
              executar(() => cobrar({ lancamento_id: lancamentoId, metodo, vencimento }));
            }}
          >
            <FormField id="cobranca-metodo" label="Como o cliente paga">
              <NativeSelect id="cobranca-metodo" value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoCobranca)}>
                {METODOS_COBRANCA.map((m) => (
                  <option key={m} value={m}>
                    {METODO_LABEL[m]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField id="cobranca-vencimento" label="Vencimento da cobrança">
              <Input id="cobranca-vencimento" type="date" min={hoje} value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
            </FormField>
            <Button type="submit" disabled={pendente}>
              {pendente ? "Criando…" : "Criar cobrança"}
            </Button>
            {ambienteTeste ? (
              <p className="text-xs text-muted-foreground sm:col-span-3">Conta de teste conectada: a cobrança não movimenta dinheiro de verdade.</p>
            ) : null}
          </form>
        )
      ) : null}
    </div>
  );
}
