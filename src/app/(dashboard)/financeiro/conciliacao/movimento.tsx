"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { BotaoAcao, FormAcao } from "@/components/form-acao";
import { FormField } from "@/components/form-field";
import { cn } from "@/lib/utils";
import { CATEGORIAS } from "@/lib/financeiro";
import { tratarResultado } from "@/lib/form";
import { dataBr } from "@/lib/os";
import { moeda } from "@/lib/vendas";
import { buscarContas, conciliarLinha, ignorarLinha, lancarDaLinha } from "./actions";
import type { ContaOpcao, Pendente } from "./tipos";

type Modo = "contas" | "lancar" | "ignorar" | null;

const titulo = (c: ContaOpcao) => `${c.descricao}${c.parcelas > 1 ? ` (${c.parcela}/${c.parcelas})` : ""}`;

function ResumoConta({ c, entrada }: { c: ContaOpcao; entrada: boolean }) {
  return (
    <span className="grid min-w-0">
      <span className="font-medium break-words">
        {titulo(c)} · {moeda(c.valor)}
      </span>
      <span className="text-xs text-muted-foreground">
        {[
          c.quem,
          c.pago_em ? `já ${entrada ? "recebida" : "paga"} em ${dataBr(c.pago_em)}` : `em aberto, vence ${dataBr(c.vencimento)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </span>
  );
}

export function Movimento({ m, podeConferir }: { m: Pendente; podeConferir: boolean }) {
  const [modo, setModo] = useState<Modo>(null);
  const entrada = m.valor > 0;
  const alternar = (novo: Modo) => setModo((atual) => (atual === novo ? null : novo));

  return (
    <li className="grid gap-3 rounded-md border p-4" data-testid="movimento">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <p className="font-medium break-words">{m.descricao}</p>
          <p className="text-xs text-muted-foreground">
            {dataBr(m.data)} · {m.conta}
          </p>
        </div>
        <p className={cn("font-semibold whitespace-nowrap", entrada ? "text-emerald-700 dark:text-emerald-400" : "text-foreground")}>
          {entrada ? "Entrou" : "Saiu"} {moeda(Math.abs(m.valor))}
        </p>
      </div>

      {m.repetida ? (
        <p className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          Há outro movimento igual já conferido nesta semana. Pode ser pagamento em dobro.
        </p>
      ) : null}

      {m.sugestoes.length ? (
        <ul className="grid gap-2 text-sm" aria-label="Contas parecidas">
          {m.sugestoes.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2">
              <div className="min-w-0">
                <ResumoConta c={s} entrada={entrada} />
                {!s.exato ? <span className="text-xs text-muted-foreground">Mesmo nome, valor diferente</span> : null}
              </div>
              {s.cobranca_aberta ? (
                <Link href={`/financeiro/${s.id}`} className="text-sm underline">
                  Tem cobrança aberta. Cancele a cobrança para dar baixa
                </Link>
              ) : podeConferir && s.exato ? (
                <BotaoAcao variante="default" acao={() => conciliarLinha({ linha_id: m.id, lancamentos: [s.id] })}>
                  É esta
                </BotaoAcao>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {podeConferir ? (
        <div className="flex flex-wrap gap-2">
          {m.tarifa && !m.sugestoes.some((s) => s.exato) ? <LancarTaxa m={m} /> : null}
          {m.transferencia ? (
            <BotaoAcao variante="default" acao={() => ignorarLinha({ linha_id: m.id, motivo: "transferencia" })}>
              É transferência entre minhas contas
            </BotaoAcao>
          ) : null}
          <Button type="button" size="sm" variant="outline" aria-expanded={modo === "contas"} onClick={() => alternar("contas")}>
            Escolher contas
          </Button>
          <Button type="button" size="sm" variant="outline" aria-expanded={modo === "lancar"} onClick={() => alternar("lancar")}>
            Lançar no Financeiro
          </Button>
          <Button type="button" size="sm" variant="ghost" aria-expanded={modo === "ignorar"} onClick={() => alternar("ignorar")}>
            Não é receita nem despesa
          </Button>
        </div>
      ) : null}

      {modo === "contas" ? <EscolherContas m={m} /> : null}
      {modo === "lancar" ? <Lancar m={m} /> : null}
      {modo === "ignorar" ? <Ignorar m={m} /> : null}
    </li>
  );
}

function EscolherContas({ m }: { m: Pendente }) {
  const entrada = m.valor > 0;
  const total = Math.abs(m.valor);
  const [q, setQ] = useState("");
  const [achadas, setAchadas] = useState<ContaOpcao[] | null>(null);
  const [marcadas, setMarcadas] = useState<ContaOpcao[]>([]);
  const [diferenca, setDiferenca] = useState<"desconto" | "aberto" | "juros" | "taxa" | "">("");
  const [pendente, startTransition] = useTransition();

  const buscar = (e?: React.FormEvent) => {
    e?.preventDefault();
    startTransition(async () => {
      const r = await buscarContas({ linha_id: m.id, q });
      if (tratarResultado(r) && r.ok) setAchadas(r.data ?? []);
    });
  };
  const alternar = (c: ContaOpcao) => {
    setDiferenca("");
    setMarcadas((l) => (l.some((x) => x.id === c.id) ? l.filter((x) => x.id !== c.id) : [...l, c]));
  };

  const soma = marcadas.reduce((s, c) => s + Math.round(c.valor * 100), 0) / 100;
  const dif = Math.round((soma - total) * 100) / 100;
  const umaAberta = marcadas.length === 1 && !marcadas[0].pago_em;
  const opcoes: { v: typeof diferenca; l: string }[] =
    !marcadas.length || dif === 0
      ? []
      : dif > 0
        ? [
            ...(entrada ? [{ v: "taxa" as const, l: "Taxa descontada (maquininha ou banco)" }] : []),
            ...(umaAberta
              ? [
                  { v: "aberto" as const, l: "Continua em aberto" },
                  { v: "desconto" as const, l: "Foi desconto" },
                ]
              : []),
          ]
        : umaAberta
          ? [{ v: "juros" as const, l: "Juros ou acréscimo" }]
          : [];
  const pronto = marcadas.length > 0 && (dif === 0 || diferenca !== "");
  // As marcadas continuam na lista mesmo que a nova busca não as traga.
  const lista = [...marcadas, ...(achadas ?? []).filter((c) => !marcadas.some((x) => x.id === c.id))];

  return (
    <div className="grid gap-3 border-t pt-3 text-sm">
      <form onSubmit={buscar} className="flex gap-2" role="search">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={entrada ? "OS, descrição ou cliente" : "Nota, descrição ou fornecedor"}
          aria-label="Buscar contas"
        />
        <Button type="submit" variant="secondary" disabled={pendente}>
          {pendente ? "Buscando…" : "Buscar"}
        </Button>
      </form>
      {lista.length ? (
        <ul className="grid max-h-72 gap-1 overflow-y-auto">
          {lista.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/50">
                <input type="checkbox" className="mt-1" checked={marcadas.some((x) => x.id === c.id)} onChange={() => alternar(c)} />
                <ResumoConta c={c} entrada={entrada} />
              </label>
            </li>
          ))}
        </ul>
      ) : achadas ? (
        <p className="text-muted-foreground">Nenhuma conta encontrada.</p>
      ) : null}
      {marcadas.length ? (
        <p>
          Somam <strong>{moeda(soma)}</strong>
          {dif === 0 ? " e batem com o extrato." : `. O extrato tem ${moeda(Math.abs(dif))} a ${dif > 0 ? "menos" : "mais"}.`}
        </p>
      ) : null}
      {opcoes.length ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 font-medium">O que é a diferença?</legend>
          {opcoes.map((o) => (
            <label key={o.v} className="flex items-center gap-2">
              <input type="radio" name={`dif-${m.id}`} checked={diferenca === o.v} onChange={() => setDiferenca(o.v)} />
              {o.l}
            </label>
          ))}
        </fieldset>
      ) : marcadas.length && dif !== 0 ? (
        <p className="text-muted-foreground">Marque ou desmarque contas até a soma bater.</p>
      ) : null}
      {pronto ? (
        <div>
          <BotaoAcao
            variante="default"
            acao={() => conciliarLinha({ linha_id: m.id, lancamentos: marcadas.map((c) => c.id), diferenca: diferenca || undefined })}
          >
            Confirmar
          </BotaoAcao>
        </div>
      ) : null}
    </div>
  );
}

function LancarTaxa({ m }: { m: Pendente }) {
  return (
    <BotaoAcao
      variante="default"
      acao={() => {
        const dados = new FormData();
        dados.set("linha_id", m.id);
        dados.set("descricao", m.descricao.slice(0, 200));
        dados.set("categoria", "taxas_bancarias");
        return lancarDaLinha(dados);
      }}
    >
      É taxa do banco
    </BotaoAcao>
  );
}

function Lancar({ m }: { m: Pendente }) {
  const tipo = m.valor > 0 ? "receber" : "pagar";
  return (
    <div className="border-t pt-3">
      <FormAcao acao={lancarDaLinha} rotulo="Lançar" enviando="Lançando…" nome="Lançar movimento no Financeiro">
        {(erros) => (
          <>
            <input type="hidden" name="linha_id" value={m.id} />
            <FormField id={`desc-${m.id}`} label="Descrição" error={erros.descricao}>
              <Input id={`desc-${m.id}`} name="descricao" defaultValue={m.descricao.slice(0, 200)} />
            </FormField>
            <FormField id={`cat-${m.id}`} label="Categoria" error={erros.categoria}>
              <NativeSelect id={`cat-${m.id}`} name="categoria" defaultValue={m.tarifa ? "taxas_bancarias" : ""}>
                <option value="">Escolha</option>
                {Object.entries(CATEGORIAS[tipo]).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </>
        )}
      </FormAcao>
    </div>
  );
}

function Ignorar({ m }: { m: Pendente }) {
  const [observacao, setObservacao] = useState("");
  return (
    <div className="grid gap-3 border-t pt-3 text-sm">
      {!m.transferencia ? (
        <div>
          <BotaoAcao acao={() => ignorarLinha({ linha_id: m.id, motivo: "transferencia" })}>É transferência entre minhas contas</BotaoAcao>
        </div>
      ) : null}
      <FormField id={`obs-${m.id}`} label="Outro motivo">
        <Input id={`obs-${m.id}`} value={observacao} maxLength={500} onChange={(e) => setObservacao(e.target.value)} />
      </FormField>
      <div>
        <BotaoAcao acao={() => ignorarLinha({ linha_id: m.id, motivo: "outro", observacao })}>Ignorar movimento</BotaoAcao>
      </div>
    </div>
  );
}
