import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import type { Etapa, StatusOs } from "@/lib/os";
import { Kanban, type CartaoOs } from "./kanban";

export const metadata: Metadata = { title: "Chão de fábrica" };

const NO_CHAO: StatusOs[] = ["em_analise", "aguardando_aprovacao", "aprovada", "em_execucao", "pronta"];

export default async function ProducaoPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();

  const [{ data: ordens }, { data: abertas }, { data: equipe }] = await Promise.all([
    supabase
      .from("ordens_servico")
      .select(
        "id, numero, status, etapa_atual, previsao_entrega, tipo, clientes(nome), motores(descricao, modelos_motor(fabricante, modelo))",
      )
      .in("status", NO_CHAO)
      .not("etapa_atual", "is", null)
      .order("previsao_entrega", { ascending: true, nullsFirst: false })
      .order("numero"),
    supabase.from("os_etapas").select("os_id, iniciada_em, operador_id, retrabalho").is("finalizada_em", null),
    supabase.rpc("nomes_equipe"),
  ]);

  const nomes = new Map(((equipe ?? []) as { user_id: string; nome: string }[]).map((e) => [e.user_id, e.nome]));
  const etapaAberta = new Map((abertas ?? []).map((e) => [e.os_id, e]));

  const cartoes: CartaoOs[] = (ordens ?? []).map((o) => {
    const motor = o.motores as unknown as {
      descricao: string | null;
      modelos_motor: { fabricante: string; modelo: string } | null;
    };
    const aberta = etapaAberta.get(o.id);
    return {
      id: o.id,
      numero: o.numero,
      status: o.status as StatusOs,
      etapa: o.etapa_atual as Etapa,
      garantia: o.tipo === "garantia",
      cliente: (o.clientes as unknown as { nome: string }).nome,
      motor: motor.modelos_motor ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}` : (motor.descricao ?? "Motor"),
      previsao: o.previsao_entrega,
      desde: aberta?.iniciada_em ?? null,
      operadorId: aberta?.operador_id ?? null,
      operador: aberta?.operador_id ? (nomes.get(aberta.operador_id) ?? null) : null,
      retrabalho: aberta?.retrabalho ?? false,
    };
  });

  const podeMover = ctx.papel !== null && ["owner", "admin", "atendente", "tecnico"].includes(ctx.papel);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Chão de fábrica</h1>
          <p className="text-sm text-muted-foreground">
            Arraste o cartão ou use as setas. Cada mudança fecha o tempo da etapa e registra o operador.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/producao/relatorio">Tempos por operador</Link>
        </Button>
      </div>
      <Kanban cartoes={cartoes} podeMover={podeMover} usuarioId={ctx.userId} />
    </div>
  );
}
