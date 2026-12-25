"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions";
import type { ResumoAcao } from "@/lib/assistente/acoes";
import { confirmarAcao, recusarAcao } from "./actions";
import type { EventoResposta } from "./eventos";
import { TextoAssistente } from "./texto";

export type MensagemTela = { id: number; papel: "user" | "assistant"; texto: string; created_at: string };
export type AcaoTela = {
  id: string;
  resumo: ResumoAcao;
  status: "pendente" | "executando" | "executada" | "recusada" | "falhou";
  erro: string | null;
  created_at: string;
};

const SUGESTOES = [
  "Como está a empresa hoje?",
  "O que eu preciso resolver primeiro?",
  "Quanto entrou e saiu este mês?",
  "Quais OS estão atrasadas?",
  "Quem está me devendo?",
];

const FALHA = "A conexão caiu. Recarregue a página para ver se a resposta chegou antes de perguntar de novo.";

async function enviarPergunta(conversa: string | null, pergunta: string, aoAndar: (t: string) => void): Promise<EventoResposta> {
  const r = await fetch("/assistente/perguntar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ conversa, pergunta }),
  });
  if (!r.ok || !r.body || r.redirected) return { tipo: "erro", texto: "Não foi possível enviar. Recarregue a página e tente de novo." };
  const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = "";
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) return { tipo: "erro", texto: FALHA };
    const linhas = (resto + value).split("\n");
    resto = linhas.pop() ?? "";
    for (const l of linhas) {
      const e = JSON.parse(l) as EventoResposta;
      if (e.tipo === "andamento") aoAndar(e.texto);
      else if (e.tipo !== "vivo") return e;
    }
  }
}

export function Conversa({ id, mensagens, acoes }: { id: string | null; mensagens: MensagemTela[]; acoes: AcaoTela[] }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [enviada, setEnviada] = useState<string | null>(null);
  const [andamento, setAndamento] = useState("");
  // Na própria conversa: o aviso flutuante cobriria o botão de enviar.
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, startTransition] = useTransition();
  const fim = useRef<HTMLDivElement>(null);
  const ocupado = enviada !== null || atualizando;

  useEffect(() => {
    if (mensagens.length || enviada) fim.current?.scrollIntoView({ block: "end" });
  }, [mensagens.length, enviada]);

  async function perguntar(pergunta: string) {
    const p = pergunta.trim();
    if (!p || ocupado) return;
    setTexto("");
    setErro(null);
    setEnviada(p);
    setAndamento("Pensando");
    const r = await enviarPergunta(id, p, setAndamento).catch((): EventoResposta => ({ tipo: "erro", texto: FALHA }));
    if (r.tipo === "fim") {
      startTransition(() => {
        if (id) router.refresh();
        else router.replace(`/assistente?c=${r.conversa}`);
        setEnviada(null);
      });
      return;
    }
    setEnviada(null);
    setTexto(p);
    if (r.tipo === "erro") setErro(r.texto);
  }

  // Cada cartão aparece logo depois da resposta que o propôs. As mensagens e os
  // cartões de uma resposta são gravados juntos, com a mesma hora.
  const daResposta = (m: MensagemTela) => (m.papel === "assistant" ? acoes.filter((a) => a.created_at === m.created_at) : []);

  return (
    <div className="grid gap-4">
      <div className="grid gap-4" aria-live="polite">
        {!mensagens.length && !enviada ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">Pergunte sobre a empresa ou peça uma ação. Nada é gravado sem a sua confirmação.</p>
            <div className="flex flex-wrap gap-2">
              {SUGESTOES.map((s) => (
                <Button key={s} type="button" variant="outline" size="sm" className="h-auto py-2 whitespace-normal" onClick={() => perguntar(s)}>
                  {s}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {mensagens.map((m) =>
          m.papel === "user" ? (
            <Minha key={m.id} texto={m.texto} />
          ) : (
            <div key={m.id} className="grid gap-3" data-testid="resposta">
              <TextoAssistente texto={m.texto} />
              {daResposta(m).map((a) => (
                <CartaoAcao key={a.id} acao={a} />
              ))}
            </div>
          ),
        )}
        {enviada ? (
          <>
            <Minha texto={enviada} />
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <LoaderCircle aria-hidden className="size-4 animate-spin" />
              {andamento}…
            </p>
          </>
        ) : null}
        <div ref={fim} className="scroll-mb-40" />
      </div>

      <form
        className="sticky bottom-0 flex flex-wrap items-end gap-2 border-t bg-background py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void perguntar(texto);
        }}
      >
        {erro ? (
          <p role="alert" className="w-full text-sm text-destructive">
            {erro}
          </p>
        ) : null}
        <Textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void perguntar(texto);
            }
          }}
          maxLength={2000}
          rows={2}
          placeholder="Escreva sua pergunta"
          aria-label="Pergunta"
          className="min-h-12 flex-1 resize-none text-base md:text-sm"
        />
        <Button type="submit" size="icon" aria-label="Enviar" disabled={ocupado || !texto.trim()}>
          <Send aria-hidden className="size-4" />
        </Button>
      </form>
    </div>
  );
}

function Minha({ texto }: { texto: string }) {
  return <p className="ml-auto max-w-[85%] rounded-lg bg-secondary px-3 py-2 text-sm whitespace-pre-wrap break-words">{texto}</p>;
}

const STATUS: Record<Exclude<AcaoTela["status"], "pendente">, { label: string; variante: React.ComponentProps<typeof Badge>["variant"] }> = {
  executando: { label: "Sem resposta: confira na tela do registro", variante: "outline" },
  executada: { label: "Feito", variante: "default" },
  recusada: { label: "Recusada", variante: "outline" },
  falhou: { label: "Não foi feito", variante: "destructive" },
};

function CartaoAcao({ acao }: { acao: AcaoTela }) {
  const [pendente, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const decidir = (f: (id: string) => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await f(acao.id);
      setErro(r.ok ? null : r.error);
    });
  return (
    <Card data-testid="proposta">
      <CardContent className="grid gap-3 p-4 text-sm">
        <h3 className="font-medium">{acao.resumo.titulo}</h3>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          {acao.resumo.linhas.map(([rotulo, valor]) => (
            <div key={rotulo} className="contents">
              <dt className="text-muted-foreground">{rotulo}</dt>
              <dd className="break-words">{valor}</dd>
            </div>
          ))}
        </dl>
        {acao.status === "pendente" ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={pendente} onClick={() => decidir(confirmarAcao)}>
              {pendente ? "Aguarde…" : "Confirmar"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pendente} onClick={() => decidir(recusarAcao)}>
              Recusar
            </Button>
          </div>
        ) : (
          <div className="grid justify-items-start gap-1">
            <Badge variant={STATUS[acao.status].variante}>{STATUS[acao.status].label}</Badge>
          </div>
        )}
        {(acao.erro ?? erro) ? <p className="text-destructive">{acao.erro ?? erro}</p> : null}
      </CardContent>
    </Card>
  );
}
