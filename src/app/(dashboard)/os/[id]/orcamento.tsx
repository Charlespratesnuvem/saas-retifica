"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { tratarResultado } from "@/lib/form";
import { moeda, numeroBrLivre, precoPorPerfil, quantidadeBr, type PrecosServico } from "@/lib/vendas";
import type { TipoCliente } from "@/lib/validation/clientes";
import { adicionarItem, removerItem, salvarDadosOrcamento } from "./orcamento-actions";

export type LinhaItem = {
  id: string;
  tipo: "servico" | "peca";
  descricao: string;
  quantidade: number;
  unidade: string;
  valor_unitario: number;
  valor_total: number;
  origem_peca: "retifica" | "cliente" | null;
  peca_id: string | null;
  estoque_situacao: "reservada" | "baixada" | null;
};

export type ServicoCatalogo = PrecosServico & { id: string; descricao: string; unidade: string };

/** Peça do estoque para escolher no orçamento. */
export type PecaCatalogo = {
  id: string;
  codigo: string;
  descricao: string;
  unidade: string;
  preco: number | null;
  preco_oficina: number | null;
  preco_frotista: number | null;
  disponivel: number;
  compativel: boolean;
};

export type DadosOrcamento = { desconto: number; prazo_dias: number | null; validade: string | null; condicoes: string | null };

function valorBr(n: number | null) {
  return n === null ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function Orcamento({
  osId,
  itens,
  servicos,
  pecas,
  tipoCliente,
  dados,
  podeEditar,
}: {
  osId: string;
  itens: LinhaItem[];
  servicos: ServicoCatalogo[];
  pecas: PecaCatalogo[];
  tipoCliente: TipoCliente;
  dados: DadosOrcamento;
  podeEditar: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  const servicosOs = itens.filter((i) => i.tipo === "servico");
  const pecasRetifica = itens.filter((i) => i.tipo === "peca" && i.origem_peca === "retifica");
  const pecasCliente = itens.filter((i) => i.tipo === "peca" && i.origem_peca === "cliente");
  const soma = (l: LinhaItem[]) => l.reduce((s, i) => s + i.valor_total, 0);
  const subtotal = soma(servicosOs) + soma(pecasRetifica);
  const total = subtotal - dados.desconto;

  const remover = (id: string) =>
    startTransition(async () => void tratarResultado(await removerItem({ id, os_id: osId })));

  const tabela = (titulo: string, lista: LinhaItem[], semValor = false) =>
    lista.length ? (
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{titulo}</h3>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <tbody>
              {lista.map((i) => (
                <tr key={i.id} className="border-t first:border-t-0">
                  <td className="px-3 py-2">
                    {i.descricao}
                    {i.tipo === "peca" && i.origem_peca === "retifica" ? <SituacaoEstoque item={i} /> : null}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">
                    {quantidadeBr(i.quantidade)} {i.unidade}
                  </td>
                  {semValor ? (
                    <td className="px-3 py-2 text-right text-muted-foreground" colSpan={2}>
                      fornecida pelo cliente
                    </td>
                  ) : (
                    <>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">{moeda(i.valor_unitario)}</td>
                      <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{moeda(i.valor_total)}</td>
                    </>
                  )}
                  {podeEditar ? (
                    <td className="w-10 px-1 py-1 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2"
                        disabled={pendente}
                        aria-label={`Remover ${i.descricao}`}
                        onClick={() => remover(i.id)}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    ) : null;

  return (
    <div className="grid gap-5">
      {itens.length ? (
        <>
          {tabela("Serviços", servicosOs)}
          {tabela("Peças da retífica", pecasRetifica)}
          {tabela("Peças fornecidas pelo cliente (só conferência, sem cobrança)", pecasCliente, true)}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhum item no orçamento ainda.</p>
      )}

      {podeEditar ? <NovoItem osId={osId} servicos={servicos} pecas={pecas} tipoCliente={tipoCliente} /> : null}

      <div className="grid gap-4 md:grid-cols-[1fr_16rem]">
        <DadosForm osId={osId} dados={dados} podeEditar={podeEditar} />
        <dl className="grid h-fit gap-1 rounded-md border p-3 text-sm" aria-label="Totais do orçamento">
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Serviços</dt>
            <dd>{moeda(soma(servicosOs))}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Peças da retífica</dt>
            <dd>{moeda(soma(pecasRetifica))}</dd>
          </div>
          {dados.desconto > 0 ? (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Desconto</dt>
              <dd>− {moeda(dados.desconto)}</dd>
            </div>
          ) : null}
          <div className="mt-1 flex justify-between border-t pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd data-testid="total-orcamento">{moeda(total)}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function SituacaoEstoque({ item }: { item: LinhaItem }) {
  const [texto, cor] = !item.peca_id
    ? ["sem cadastro, não baixa estoque", "text-muted-foreground"]
    : item.estoque_situacao === "baixada"
      ? ["baixada do estoque", "text-emerald-700 dark:text-emerald-400"]
      : item.estoque_situacao === "reservada"
        ? ["reservada no estoque", "text-sky-700 dark:text-sky-400"]
        : ["do estoque (reserva na aprovação)", "text-muted-foreground"];
  return <div className={`text-xs ${cor}`}>{texto}</div>;
}

function NovoItem({
  osId,
  servicos,
  pecas,
  tipoCliente,
}: {
  osId: string;
  servicos: ServicoCatalogo[];
  pecas: PecaCatalogo[];
  tipoCliente: TipoCliente;
}) {
  const [tipo, setTipo] = useState<"servico" | "peca">("servico");
  const [servicoId, setServicoId] = useState("");
  const [pecaId, setPecaId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [unidade, setUnidade] = useState("un");
  const [valor, setValor] = useState("");
  const [origem, setOrigem] = useState<"retifica" | "cliente">("retifica");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, startTransition] = useTransition();
  const doCliente = tipo === "peca" && origem === "cliente";

  function escolherServico(id: string) {
    setServicoId(id);
    const s = servicos.find((x) => x.id === id);
    if (!s) return;
    setDescricao(s.descricao);
    setUnidade(s.unidade);
    setValor(valorBr(precoPorPerfil(s, tipoCliente)));
  }

  function escolherPeca(id: string) {
    setPecaId(id);
    const p = pecas.find((x) => x.id === id);
    if (!p) return;
    setDescricao(p.descricao);
    setUnidade(p.unidade);
    setValor(valorBr(precoPorPerfil({ preco: p.preco, preco_oficina: p.preco_oficina, preco_frotista: p.preco_frotista }, tipoCliente)));
  }

  function limpar() {
    setServicoId("");
    setPecaId("");
    setDescricao("");
    setQuantidade("1");
    setUnidade("un");
    setValor("");
    setErros({});
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const r = await adicionarItem({
        os_id: osId,
        tipo,
        servico_id: tipo === "servico" && servicoId ? servicoId : undefined,
        peca_id: tipo === "peca" && origem === "retifica" && pecaId ? pecaId : undefined,
        descricao,
        quantidade,
        unidade,
        valor_unitario: doCliente ? "0" : valor,
        origem_peca: tipo === "peca" ? origem : undefined,
      });
      if (!r.ok && r.fieldErrors) {
        setErros(Object.fromEntries(Object.entries(r.fieldErrors).map(([k, v]) => [k, v?.[0] ?? ""])));
      }
      if (tratarResultado(r)) limpar();
    });
  }

  return (
    <form onSubmit={enviar} className="grid gap-3 rounded-md border border-dashed p-3" aria-label="Incluir item no orçamento">
      <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Tipo do item">
        {(
          [
            ["servico", "Serviço"],
            ["peca", "Peça"],
          ] as const
        ).map(([v, l]) => (
          <label key={v} className="flex items-center gap-2">
            <input
              type="radio"
              name="tipo-item"
              checked={tipo === v}
              onChange={() => {
                setTipo(v);
                limpar();
              }}
            />
            {l}
          </label>
        ))}
        {tipo === "peca" ? (
          <span className="flex flex-wrap items-center gap-4 border-l pl-4">
            {(
              [
                ["retifica", "Da retífica (cobrada)"],
                ["cliente", "Do cliente (sem cobrança)"],
              ] as const
            ).map(([v, l]) => (
              <label key={v} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="origem-peca"
                  checked={origem === v}
                  onChange={() => {
                    setOrigem(v);
                    setPecaId("");
                  }}
                />
                {l}
              </label>
            ))}
          </span>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem_5rem_8rem_auto] sm:items-end">
        {tipo === "servico" && servicos.length ? (
          <div className="grid gap-2 sm:col-span-5">
            <Label htmlFor="item-catalogo">Serviço do catálogo</Label>
            <NativeSelect id="item-catalogo" value={servicoId} onChange={(e) => escolherServico(e.target.value)}>
              <option value="">Escolher do catálogo ou digitar abaixo…</option>
              {servicos.map((s) => {
                const p = precoPorPerfil(s, tipoCliente);
                return (
                  <option key={s.id} value={s.id}>
                    {s.descricao}
                    {p !== null ? ` · ${moeda(p)}` : ""}
                  </option>
                );
              })}
            </NativeSelect>
          </div>
        ) : null}
        {tipo === "peca" && origem === "retifica" && pecas.length ? (
          <div className="grid gap-2 sm:col-span-5">
            <Label htmlFor="item-peca">Peça do estoque</Label>
            <NativeSelect id="item-peca" value={pecaId} onChange={(e) => escolherPeca(e.target.value)}>
              <option value="">Escolher do estoque ou digitar abaixo (sem cadastro)…</option>
              {[true, false].map((compat) => {
                const lista = pecas.filter((p) => p.compativel === compat);
                if (!lista.length) return null;
                return (
                  <optgroup key={String(compat)} label={compat ? "Compatíveis com este motor" : "Outras peças"}>
                    {lista.map((p) => {
                      const preco = precoPorPerfil(p, tipoCliente);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.descricao} ({p.codigo}) · disp. {quantidadeBr(p.disponivel)} {p.unidade}
                          {preco !== null ? ` · ${moeda(preco)}` : ""}
                        </option>
                      );
                    })}
                  </optgroup>
                );
              })}
            </NativeSelect>
            {pecaId && (pecas.find((p) => p.id === pecaId)?.disponivel ?? 0) < (numeroBrLivre(quantidade) ?? 0) ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Disponível menor que a quantidade: a peça precisa ser comprada antes de a OS ficar pronta.
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="grid gap-2">
          <Label htmlFor="item-descricao">Descrição</Label>
          <Input id="item-descricao" value={descricao} onChange={(e) => setDescricao(e.target.value)} aria-invalid={!!erros.descricao} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="item-quantidade">Qtd.</Label>
          <Input id="item-quantidade" inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="item-unidade">Unid.</Label>
          <Input id="item-unidade" value={unidade} onChange={(e) => setUnidade(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="item-valor">Valor unit. (R$)</Label>
          <Input
            id="item-valor"
            inputMode="decimal"
            value={doCliente ? "0,00" : valor}
            disabled={doCliente}
            onChange={(e) => setValor(e.target.value)}
            aria-invalid={!!erros.valor_unitario}
          />
        </div>
        <Button type="submit" disabled={pendente || descricao.trim().length < 2}>
          Incluir
        </Button>
      </div>
      {Object.values(erros).filter(Boolean).length ? (
        <p role="alert" className="text-sm text-destructive">
          {Object.values(erros).filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {numeroBrLivre(valor) === null && tipo === "servico" && servicoId ? (
        <p className="text-xs text-muted-foreground">Este serviço não tem preço no catálogo. Informe o valor.</p>
      ) : null}
    </form>
  );
}

function DadosForm({ osId, dados, podeEditar }: { osId: string; dados: DadosOrcamento; podeEditar: boolean }) {
  const [desconto, setDesconto] = useState(valorBr(dados.desconto || null));
  const [prazo, setPrazo] = useState(dados.prazo_dias ? String(dados.prazo_dias) : "");
  const [validade, setValidade] = useState(dados.validade ?? "");
  const [condicoes, setCondicoes] = useState(dados.condicoes ?? "");
  const [pendente, startTransition] = useTransition();

  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          tratarResultado(
            await salvarDadosOrcamento({ os_id: osId, desconto, prazo_dias: prazo, validade, condicoes }),
          );
        });
      }}
    >
      <fieldset disabled={!podeEditar || pendente} className="contents">
        <div className="grid gap-2">
          <Label htmlFor="orc-desconto">Desconto (R$)</Label>
          <Input id="orc-desconto" inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="orc-prazo">Prazo de execução (dias)</Label>
          <Input id="orc-prazo" inputMode="numeric" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="orc-validade">Válido até</Label>
          <Input id="orc-validade" type="date" value={validade} onChange={(e) => setValidade(e.target.value)} />
        </div>
        <div className="grid gap-2 sm:col-span-3">
          <Label htmlFor="orc-condicoes">Condições de pagamento e observações</Label>
          <Textarea id="orc-condicoes" rows={2} value={condicoes} onChange={(e) => setCondicoes(e.target.value)} />
        </div>
      </fieldset>
      {podeEditar ? (
        <div>
          <Button type="submit" variant="outline" disabled={pendente}>
            Salvar condições
          </Button>
        </div>
      ) : null}
    </form>
  );
}
