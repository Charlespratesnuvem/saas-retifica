import type { Metadata } from "next";
import Link from "next/link";
import { Phone } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { situacaoLancamento } from "@/lib/financeiro";
import type { Etapa, StatusOs } from "@/lib/os";
import { colunaDaOs, type LigarHoje } from "@/lib/quadro";
import { lerQuadroConfig } from "@/lib/quadro-config";
import { hojeSp } from "@/lib/vendas";
import { AtualizarSozinho } from "./atualizar-sozinho";
import { Kanban, type CartaoOs } from "./kanban";

export const metadata: Metadata = { title: "Quadro de produção" };

type Pagamento = CartaoOs["pagamento"];

export default async function ProducaoPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const balcao = ["owner", "admin", "atendente"].includes(ctx.papel);

  const [cfg, { data: ordens, error }, { data: abertas }, { data: equipe }, { count: entradas }, { data: ligar }, { data: conferir }] = await Promise.all([
    lerQuadroConfig(),
    supabase
      .from("ordens_servico")
      .select(
        `id, numero, numero_externo, status, etapa_atual, previsao_entrega, tipo, a_faturar, aguardando_pecas_desde,
         aguardando_pecas_nota, nao_autorizada_em, orcamento_recusado_em, clientes(nome),
         motores(descricao, modelos_motor(fabricante, modelo)), analises_dimensionais(status)`,
      )
      .or("status.in.(em_analise,aguardando_aprovacao,aprovada,em_execucao,pronta),and(status.eq.entregue,a_faturar.is.true)")
      .order("previsao_entrega", { ascending: true, nullsFirst: false })
      .order("numero"),
    supabase.from("os_etapas").select("os_id, iniciada_em, operador_id, retrabalho").is("finalizada_em", null),
    supabase.rpc("nomes_equipe"),
    supabase.from("ordens_servico").select("id", { count: "exact", head: true }).eq("status", "recebida"),
    balcao ? supabase.rpc("ligar_hoje") : Promise.resolve({ data: [] }),
    supabase.from("os_lancamentos").select("os_id").eq("situacao", "conferir"),
  ]);
  if (error) console.error("[quadro]", error);

  // Só quem vê o financeiro recebe estas linhas; para os outros a etiqueta não aparece.
  const prontas = (ordens ?? []).filter((o) => o.status === "pronta" || o.status === "entregue").map((o) => o.id);
  const { data: contas } = prontas.length
    ? await supabase.from("lancamentos").select("os_id, status, vencimento").in("os_id", prontas).neq("status", "cancelado")
    : { data: [] };
  const hoje = hojeSp();
  const pagamentos = new Map<string, Pagamento>();
  for (const c of contas ?? []) {
    const s = situacaoLancamento(c.status, c.vencimento, hoje);
    const novo: Pagamento = s === "pago" ? "pago" : s === "atrasado" ? "vencido" : "a_receber";
    const antes = pagamentos.get(c.os_id);
    if (!antes || novo === "vencido" || (novo === "a_receber" && antes === "pago")) pagamentos.set(c.os_id, novo);
  }

  const nomes = new Map(((equipe ?? []) as { user_id: string; nome: string }[]).map((e) => [e.user_id, e.nome]));
  const aConferir = new Set((conferir ?? []).map((l) => l.os_id));
  const etapaAberta = new Map((abertas ?? []).map((e) => [e.os_id, e]));

  const cartoes: CartaoOs[] = (ordens ?? []).flatMap((o) => {
    const motor = o.motores as unknown as {
      descricao: string | null;
      modelos_motor: { fabricante: string; modelo: string } | null;
    };
    // Uma análise por OS: a API devolve objeto ou lista conforme a restrição.
    const analises = [o.analises_dimensionais as unknown].flat() as ({ status: string } | null)[];
    const aberta = etapaAberta.get(o.id);
    const situacao = {
      status: o.status as StatusOs,
      etapa: o.etapa_atual as Etapa | null,
      analiseConcluida: analises.some((a) => a?.status === "concluida"),
      aguardandoPecas: o.aguardando_pecas_desde !== null,
      aFaturar: o.a_faturar === true,
      naoAutorizada: o.nao_autorizada_em !== null,
    };
    const coluna = colunaDaOs(situacao);
    if (!coluna) return [];
    return {
      ...situacao,
      id: o.id,
      coluna,
      numero: o.numero,
      numeroExterno: o.numero_externo,
      garantia: o.tipo === "garantia",
      cliente: (o.clientes as unknown as { nome: string }).nome,
      motor: motor.modelos_motor ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}` : (motor.descricao ?? "Motor"),
      previsao: o.previsao_entrega,
      desde: aberta?.iniciada_em ?? null,
      operadorId: aberta?.operador_id ?? null,
      operador: aberta?.operador_id ? (nomes.get(aberta.operador_id) ?? null) : null,
      retrabalho: aberta?.retrabalho ?? false,
      faltaPeca: o.aguardando_pecas_desde ? { desde: o.aguardando_pecas_desde, nota: o.aguardando_pecas_nota ?? "" } : null,
      recusado: o.status === "aguardando_aprovacao" && o.orcamento_recusado_em !== null,
      pagamento: pagamentos.get(o.id) ?? null,
      conferir: aConferir.has(o.id),
    };
  });

  const podeMover = ["owner", "admin", "atendente", "tecnico"].includes(ctx.papel);
  const paraLigar = ((ligar ?? []) as LigarHoje[]).length;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Quadro de produção</h1>
          <p className="text-sm text-muted-foreground">
            Arraste o cartão ou use as setas. Orçamento, autorização e faturamento movem o cartão sozinhos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {balcao ? (
            <Button asChild variant={paraLigar ? "default" : "outline"}>
              <Link href="/producao/ligar">
                <Phone aria-hidden className="size-4" />
                Ligar hoje ({paraLigar})
              </Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link href="/producao/relatorio">Tempos por operador</Link>
          </Button>
        </div>
      </div>
      {error ? <p className="text-sm text-destructive">Não foi possível carregar o quadro. Atualize a página.</p> : null}
      {entradas ? (
        <Link
          href="/os?status=recebida"
          className="rounded-md border border-sky-500/50 bg-sky-500/10 px-3 py-2 text-sm hover:underline"
          data-testid="aviso-entradas"
        >
          {entradas === 1 ? "1 OS na recepção, esperando" : `${entradas} OS na recepção, esperando`} conferência e fotos para entrar no quadro.
        </Link>
      ) : null}
      <AtualizarSozinho />
      <Kanban cartoes={cartoes} config={cfg} podeMover={podeMover} balcao={balcao} usuarioId={ctx.userId} hoje={hoje} />
    </div>
  );
}
