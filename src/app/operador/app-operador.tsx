"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { comprimirImagem } from "@/lib/imagem";
import { dataBr, ETAPA_LABEL, numeroOs } from "@/lib/os";
import { aplicarPendentes, LANCAMENTO_LABEL, type ListaOperador, type PecaNaTela, type TipoLancamento } from "@/lib/operador";
import { descartar, guardar, lerFila, lerLista, novaMarca, type Guardado } from "./armazem";
import { Folha, type DadosFolha } from "./folha";
import { Instalar } from "./instalar";
import { enviarEBaixar, type Conexao } from "./sincronizar";

type Props = { userId: string; empresaId: string; nome: string; empresa: string };

const GRUPOS = [
  { estado: "fazendo", titulo: "Fazendo agora" },
  { estado: "fila", titulo: "Na fila" },
  { estado: "falta", titulo: "Esperando peça" },
] as const;

export const CHEIO = "bg-[#ff6a1a] border-[#ff6a1a] text-[#1d0c00]";
export const BOTAO = "min-h-12 flex-1 rounded-lg border px-2 text-base font-semibold disabled:opacity-50";

const plural = (n: number) => (n === 1 ? "1 lançamento guardado" : `${n} lançamentos guardados`);

function textoConexao(c: Conexao | null, pendentes: number) {
  const guardados = pendentes ? ` ${plural(pendentes)}.` : "";
  switch (c) {
    case null:
      return "Conectando…";
    case "ok":
      return pendentes ? `Enviando.${guardados}` : "Conectado. Tudo enviado.";
    case "sem_internet":
      return pendentes ? `Sem internet.${guardados}` : "Sem internet. Pode continuar lançando.";
    case "sistema_fora":
      return `O sistema não respondeu. Vou tentar de novo.${guardados}`;
    case "sem_sessao":
      return `Entre de novo para enviar.${guardados}`;
    case "outra_pessoa":
      return `Outra pessoa ou empresa entrou neste aparelho.${guardados}`;
    case "sem_permissao":
      return `Seu acesso à produção foi retirado. Fale com a oficina.${guardados}`;
  }
}

export function AppOperador({ userId, empresaId, nome, empresa }: Props) {
  const [lista, setLista] = useState<ListaOperador | null>(null);
  const [fila, setFila] = useState<Guardado[]>([]);
  const [conexao, setConexao] = useState<Conexao | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [folha, setFolha] = useState<{ peca: PecaNaTela; tipo: "terminou" | "falta_peca" } | null>(null);

  const reler = useCallback(async () => {
    const [l, f] = await Promise.all([lerLista(userId, empresaId), lerFila(userId, empresaId)]);
    setLista(l);
    setFila(f);
  }, [userId, empresaId]);

  const sincronizar = useCallback(
    async (esperar: boolean) => {
      // Uma de cada vez, mesmo com duas abas abertas, para a ordem não se perder.
      await navigator.locks.request("operador-envio", { ifAvailable: !esperar }, async (trava) => {
        if (!trava) return;
        const c = await enviarEBaixar(userId, empresaId, (t) => setAvisos((a) => [...a, t]), reler);
        await reler();
        setConexao(c);
      });
    },
    [userId, empresaId, reler],
  );

  useEffect(() => {
    const tentar = (esperar = false) => {
      sincronizar(esperar).catch((e) => console.error("[operador]", e));
    };
    const aoVoltar = () => {
      if (document.visibilityState === "visible") tentar();
    };
    const online = () => tentar(true);
    const offline = () => setConexao("sem_internet");
    const iniciar = async () => {
      await reler().catch((e) => console.error("[operador]", e));
      tentar();
    };
    void iniciar();
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", aoVoltar);
    const t = setInterval(aoVoltar, 20_000);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", aoVoltar);
      clearInterval(t);
    };
  }, [reler, sincronizar]);

  // Guarda a página no aparelho e pede para o navegador não apagar os dados.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.storage?.persist?.();
    const guardarPagina = async () => {
      const reg = await navigator.serviceWorker.register("/operador-sw.js", { scope: "/operador", updateViaCache: "none" });
      // Não usar serviceWorker.ready: quem chega pelo login ainda está num
      // documento aberto em /login, fora do escopo, e ele nunca responderia.
      const sw = reg.active ?? reg.waiting ?? reg.installing;
      if (sw && sw.state !== "activated") {
        await new Promise<void>((ok) => {
          sw.addEventListener("statechange", () => {
            if (sw.state === "activated" || sw.state === "redundant") ok();
          });
        });
      }
      const urls = performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.includes("/_next/static/"));
      reg.active?.postMessage({ tipo: "guardar", urls });
    };
    guardarPagina().catch((e) => console.error("[operador] instalação", e));
  }, []);

  async function lancar(p: PecaNaTela, tipo: TipoLancamento, dados: DadosFolha = {}) {
    try {
      const marca = novaMarca();
      const foto = dados.foto ? await comprimirImagem(dados.foto) : undefined;
      await guardar({
        ...marca,
        userId,
        empresaId,
        os_id: p.os_id,
        numero: p.numero,
        tipo,
        etapa: p.etapa,
        medida: dados.medida || undefined,
        nota: dados.nota || undefined,
        foto,
      });
      await reler();
    } catch (e) {
      console.error("[operador]", e);
      toast.error("Não foi possível guardar o lançamento neste aparelho. Tente de novo.");
      return false;
    }
    sincronizar(true).catch((e) => console.error("[operador]", e));
    return true;
  }

  async function descartarLancamento(l: Guardado) {
    await descartar(l);
    await reler();
  }

  const tela = useMemo(() => (lista ? aplicarPendentes(lista, fila) : null), [lista, fila]);
  const hoje = new Date().toDateString();
  const terminadas = tela?.terminadas.filter((t) => new Date(t.feito_em).toDateString() === hoje) ?? [];
  const recusados = fila.filter((l) => l.erro);
  const pendentes = fila.length - recusados.length;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header className="border-b px-4 pt-4 pb-3">
        <h1 className="text-2xl font-bold">Minhas peças</h1>
        <p className="text-sm text-muted-foreground">
          {nome}, {empresa}
        </p>
      </header>
      <div
        role="status"
        data-testid="conexao"
        className={cn(
          "sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm font-medium",
          conexao === null || conexao === "ok"
            ? "bg-muted text-muted-foreground"
            : "bg-[#fff0e6] text-[#7a2e00] dark:bg-[#3b2212] dark:text-[#ffc39e]",
        )}
      >
        {textoConexao(conexao, pendentes)}
        {conexao === "sem_sessao" ? (
          <a href="/login?next=/operador" className="underline">
            Entrar
          </a>
        ) : null}
        {conexao === "outra_pessoa" ? (
          <button type="button" className="underline" onClick={() => location.reload()}>
            Atualizar
          </button>
        ) : null}
      </div>

      <div className="grid gap-5 p-4 pb-10">
        <Instalar />
        {avisos.map((a, i) => (
          <Aviso key={i} texto={a} rotulo="Entendi" aoTocar={() => setAvisos((l) => l.filter((_, j) => j !== i))} />
        ))}
        {recusados.map((l) => (
          <Aviso
            key={l.seq}
            texto={`${numeroOs(l.numero)}, ${l.lancado ? "foto do serviço" : `"${LANCAMENTO_LABEL[l.tipo]}"`}: o envio não deu certo. ${l.erro}`}
            rotulo="Descartar"
            aoTocar={() => void descartarLancamento(l)}
          />
        ))}
        {tela === null ? (
          <p className="text-muted-foreground">
            {conexao === null || conexao === "ok" ? "Carregando as peças…" : "Abra o app uma vez com internet para carregar as peças."}
          </p>
        ) : null}
        {tela && !tela.pecas.length ? <p className="text-muted-foreground">Nenhuma peça para fazer agora.</p> : null}
        {GRUPOS.map(({ estado, titulo }) => {
          const pecas = tela?.pecas.filter((p) => p.estado === estado) ?? [];
          if (!pecas.length) return null;
          return (
            <section key={estado} aria-label={titulo} className="grid gap-2.5">
              <h2 className="text-sm font-semibold text-muted-foreground">{titulo}</h2>
              {pecas.map((p) => (
                <article key={p.os_id} aria-label={numeroOs(p.numero)} className="grid gap-1 rounded-xl border p-3.5">
                  <h3 className="text-xl leading-tight font-bold">{numeroOs(p.numero)}</h3>
                  <p className="text-sm text-muted-foreground">
                    {[p.motor, ETAPA_LABEL[p.etapa], p.previsao ? `previsão ${dataBr(p.previsao)}` : null, p.numero_externo ? `Master Key ${p.numero_externo}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {p.servicos ? <p>{p.servicos}</p> : null}
                  {p.falta ? <p className="text-sm">Falta: {p.falta}</p> : null}
                  {p.aguardandoEnvio ? <Aguardando /> : null}
                  <div className="mt-2 flex gap-2">
                    {estado === "fila" ? (
                      <button type="button" className={cn(BOTAO, CHEIO)} onClick={() => void lancar(p, "comecou")}>
                        Começar
                      </button>
                    ) : estado === "falta" ? (
                      <button type="button" className={cn(BOTAO, CHEIO)} onClick={() => void lancar(p, "peca_chegou")}>
                        Peça chegou
                      </button>
                    ) : (
                      <button type="button" className={cn(BOTAO, CHEIO)} onClick={() => setFolha({ peca: p, tipo: "terminou" })}>
                        Terminei
                      </button>
                    )}
                    {estado === "fazendo" && p.etapa !== "lavagem_quimica" && p.etapa !== "desmontagem" ? (
                      <button type="button" className={BOTAO} onClick={() => setFolha({ peca: p, tipo: "falta_peca" })}>
                        Falta peça
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </section>
          );
        })}
        {terminadas.length ? (
          <section aria-label="Terminadas hoje" className="grid gap-2.5">
            <h2 className="text-sm font-semibold text-muted-foreground">Terminadas hoje</h2>
            {terminadas.map((t) => (
              <article key={t.id} aria-label={numeroOs(t.numero)} className="grid gap-1 rounded-xl border p-3.5">
                <h3 className="font-bold">{numeroOs(t.numero)}</h3>
                <p className="text-sm text-muted-foreground">
                  {ETAPA_LABEL[t.etapa]}, às {new Date(t.feito_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  {t.medida ? ` · Medida final: ${t.medida}` : ""}
                </p>
                {t.aguardandoEnvio ? <Aguardando /> : null}
              </article>
            ))}
          </section>
        ) : null}
      </div>
      {folha ? (
        <Folha
          key={folha.peca.os_id + folha.tipo}
          tipo={folha.tipo}
          os={numeroOs(folha.peca.numero)}
          aoFechar={() => setFolha(null)}
          aoEnviar={(dados) => lancar(folha.peca, folha.tipo, dados)}
        />
      ) : null}
    </main>
  );
}

function Aguardando() {
  return (
    <span className="mt-1 w-fit rounded-md bg-[#fff0e6] px-2 py-0.5 text-xs font-semibold text-[#7a2e00] dark:bg-[#3b2212] dark:text-[#ffc39e]">
      Guardado, aguardando envio
    </span>
  );
}

function Aviso({ texto, rotulo, aoTocar }: { texto: string; rotulo: string; aoTocar: () => void }) {
  return (
    <div role="alert" className="grid gap-2 rounded-xl border border-amber-500 p-3.5 text-sm">
      <p>{texto}</p>
      <button type="button" className="min-h-11 w-fit rounded-lg border px-4 font-semibold" onClick={aoTocar}>
        {rotulo}
      </button>
    </div>
  );
}
