import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ToleranciaFicha = {
  id: string;
  componente: string;
  medida: string;
  tipo: "diametro" | "simples";
  unidade: string;
  posicoes: number;
  valor_nominal: number | null;
  minimo: number | null;
  maximo: number | null;
  max_ovalizacao: number | null;
  max_conicidade: number | null;
};

export type Medicao = {
  id: string;
  tolerancia_id: string;
  posicao: number;
  leituras: number[];
  componente: string;
  medida: string;
  tipo: "diametro" | "simples";
  unidade: string;
  valor_nominal: number | null;
  minimo: number | null;
  maximo: number | null;
  max_ovalizacao: number | null;
  max_conicidade: number | null;
  valor: number | null;
  ovalizacao: number | null;
  conicidade: number | null;
  resultado: "dentro" | "fora" | null;
};

export type DadosAnalise = Awaited<ReturnType<typeof carregarAnalise>>;

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Lê OS, cliente, motor, análise, ficha e medições para a tela e o PDF. */
export async function carregarAnalise(supabase: Supabase, osId: string) {
  const { data: os } = await supabase
    .from("ordens_servico")
    .select(
      `id, numero, status, km_motor, data_entrada, relato_cliente, tenant_id,
       clientes(nome, cpf_cnpj),
       motores(id, descricao, numero_motor, numero_serie, placa, aplicacao, modelo_motor_id,
               modelos_motor(fabricante, modelo))`,
    )
    .eq("id", osId)
    .maybeSingle();
  if (!os) return null;

  const { data: analise } = await supabase
    .from("analises_dimensionais")
    .select("id, status, modelo_motor_id, diagnostico, recomendacoes, iniciada_em, concluida_em, executada_por")
    .eq("os_id", osId)
    .maybeSingle();

  let tolerancias: ToleranciaFicha[] = [];
  let medicoes: Medicao[] = [];
  let modeloAnalise: { fabricante: string; modelo: string } | null = null;
  let tecnico: string | null = null;

  if (analise) {
    const [{ data: tols }, { data: meds }, { data: modelo }, { data: perfil }] = await Promise.all([
      supabase
        .from("tolerancias")
        .select(
          "id, componente, medida, tipo, unidade, posicoes, valor_nominal, minimo, maximo, max_ovalizacao, max_conicidade",
        )
        .eq("modelo_motor_id", analise.modelo_motor_id ?? "")
        .eq("ativo", true)
        .order("ordem"),
      supabase
        .from("analise_medicoes")
        .select(
          "id, tolerancia_id, posicao, leituras, componente, medida, tipo, unidade, valor_nominal, minimo, maximo, max_ovalizacao, max_conicidade, valor, ovalizacao, conicidade, resultado",
        )
        .eq("analise_id", analise.id)
        .order("posicao"),
      supabase.from("modelos_motor").select("fabricante, modelo").eq("id", analise.modelo_motor_id ?? "").maybeSingle(),
      analise.executada_por
        ? supabase.from("profiles").select("nome").eq("id", analise.executada_por).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    tolerancias = (tols ?? []).map((t) => ({
      ...t,
      tipo: t.tipo as ToleranciaFicha["tipo"],
      valor_nominal: n(t.valor_nominal),
      minimo: n(t.minimo),
      maximo: n(t.maximo),
      max_ovalizacao: n(t.max_ovalizacao),
      max_conicidade: n(t.max_conicidade),
    }));
    medicoes = (meds ?? []).map((m) => ({
      ...m,
      tipo: m.tipo as Medicao["tipo"],
      leituras: (m.leituras as (number | string)[]).map(Number),
      valor_nominal: n(m.valor_nominal),
      minimo: n(m.minimo),
      maximo: n(m.maximo),
      max_ovalizacao: n(m.max_ovalizacao),
      max_conicidade: n(m.max_conicidade),
      valor: n(m.valor),
      ovalizacao: n(m.ovalizacao),
      conicidade: n(m.conicidade),
      resultado: m.resultado as Medicao["resultado"],
    }));
    modeloAnalise = modelo ?? null;
    tecnico = perfil?.nome || null;
  }

  const cliente = os.clientes as unknown as { nome: string; cpf_cnpj: string };
  const motor = os.motores as unknown as {
    id: string;
    descricao: string | null;
    numero_motor: string | null;
    numero_serie: string | null;
    placa: string | null;
    aplicacao: string | null;
    modelo_motor_id: string | null;
    modelos_motor: { fabricante: string; modelo: string } | null;
  };

  return { os, cliente, motor, analise, tolerancias, medicoes, modeloAnalise, tecnico };
}

/** Agrupa medições por medida da ficha, incluindo medidas que só existem nas medições (ficha alterada depois). */
export function agruparMedicoes(tolerancias: ToleranciaFicha[], medicoes: Medicao[]) {
  const grupos = new Map<string, { titulo: string; tipo: "diametro" | "simples"; unidade: string; itens: Medicao[] }>();
  for (const t of tolerancias) {
    grupos.set(t.id, { titulo: `${t.componente} · ${t.medida}`, tipo: t.tipo, unidade: t.unidade, itens: [] });
  }
  for (const m of medicoes) {
    if (!grupos.has(m.tolerancia_id)) {
      grupos.set(m.tolerancia_id, { titulo: `${m.componente} · ${m.medida}`, tipo: m.tipo, unidade: m.unidade, itens: [] });
    }
    grupos.get(m.tolerancia_id)!.itens.push(m);
  }
  return [...grupos.values()].filter((g) => g.itens.length > 0);
}
