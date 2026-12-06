"use client";

import { useMemo, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { cn } from "@/lib/utils";
import { num } from "@/lib/validation/analise";
import type { Medicao, ToleranciaFicha } from "@/lib/analise";
import {
  concluirAnalise,
  iniciarAnalise,
  reabrirAnalise,
  salvarDiagnostico,
  salvarMedicoes,
} from "./actions";

export function IniciarAnalise({
  osId,
  modelos,
  modeloPadrao,
}: {
  osId: string;
  modelos: { id: string; nome: string }[];
  modeloPadrao: string;
}) {
  const [modelo, setModelo] = useState(modeloPadrao);
  const [pendente, startTransition] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <FormField id="analise-modelo" label="Ficha do modelo">
        <NativeSelect id="analise-modelo" value={modelo} onChange={(e) => setModelo(e.target.value)} className="w-72">
          <option value="">Escolha o modelo</option>
          {modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <Button
        disabled={pendente || !modelo}
        onClick={() =>
          startTransition(
            async () => void tratarResultado(await iniciarAnalise({ os_id: osId, modelo_motor_id: modelo })),
          )
        }
      >
        Iniciar análise
      </Button>
    </div>
  );
}

const ROTULOS_DIAMETRO = ["Topo X", "Topo Y", "Base X", "Base Y"];

type Grade = Record<string, string[]>;
const chave = (tol: string, pos: number) => `${tol}:${pos}`;

export function GradeMedicoes({
  osId,
  analiseId,
  tolerancias,
  medicoes,
  editavel,
}: {
  osId: string;
  analiseId: string;
  tolerancias: ToleranciaFicha[];
  medicoes: Medicao[];
  editavel: boolean;
}) {
  const salvas = useMemo(() => new Map(medicoes.map((m) => [chave(m.tolerancia_id, m.posicao), m])), [medicoes]);
  const inicial = useMemo(() => {
    const g: Grade = {};
    for (const t of tolerancias) {
      const qtd = t.tipo === "diametro" ? 4 : 1;
      for (let p = 1; p <= t.posicoes; p++) {
        const m = salvas.get(chave(t.id, p));
        g[chave(t.id, p)] = Array.from({ length: qtd }, (_, i) => (m ? num(m.leituras[i]) : ""));
      }
    }
    return g;
  }, [tolerancias, salvas]);
  const [grade, setGrade] = useState<Grade>(inicial);
  const [base, setBase] = useState(inicial);
  const [pendente, startTransition] = useTransition();
  // Depois de salvar, a página traz valores novos: reinicia a grade.
  if (base !== inicial) {
    setBase(inicial);
    setGrade(inicial);
  }
  const alterada = JSON.stringify(grade) !== JSON.stringify(inicial);

  function salvar() {
    const lista = tolerancias.flatMap((t) =>
      Array.from({ length: t.posicoes }, (_, i) => ({
        tolerancia_id: t.id,
        posicao: i + 1,
        leituras: grade[chave(t.id, i + 1)],
      })),
    );
    startTransition(async () => {
      tratarResultado(await salvarMedicoes({ os_id: osId, analise_id: analiseId, medicoes: lista }));
    });
  }

  return (
    <div className="grid gap-6">
      {tolerancias.map((t) => {
        const diametro = t.tipo === "diametro";
        const limites = [
          t.minimo !== null && `mín. ${num(t.minimo)}`,
          t.maximo !== null && `máx. ${num(t.maximo)}`,
          t.max_ovalizacao !== null && `ovaliz. ≤ ${num(t.max_ovalizacao)}`,
          t.max_conicidade !== null && `conic. ≤ ${num(t.max_conicidade)}`,
        ].filter(Boolean);
        return (
          <section key={t.id} className="grid gap-2" aria-label={`${t.componente} · ${t.medida}`}>
            <h3 className="text-sm font-medium">
              {t.componente} · {t.medida}{" "}
              <span className="font-normal text-muted-foreground">
                ({t.unidade}
                {limites.length ? `; ${limites.join(", ")}` : "; sem limites na ficha"})
              </span>
            </h3>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Posição</th>
                    {(diametro ? ROTULOS_DIAMETRO : ["Leitura"]).map((r) => (
                      <th key={r} className="px-2 py-1.5 font-medium">
                        {r}
                      </th>
                    ))}
                    {diametro ? (
                      <>
                        <th className="px-2 py-1.5 font-medium">Ovaliz.</th>
                        <th className="px-2 py-1.5 font-medium">Conic.</th>
                      </>
                    ) : null}
                    <th className="px-2 py-1.5 font-medium">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: t.posicoes }, (_, i) => {
                    const k = chave(t.id, i + 1);
                    const m = salvas.get(k);
                    return (
                      <tr key={k} className="border-t">
                        <td className="px-2 py-1.5 whitespace-nowrap">{i + 1}</td>
                        {grade[k].map((v, j) => (
                          <td key={j} className="px-1 py-1">
                            <Input
                              aria-label={`${t.medida} posição ${i + 1} ${diametro ? ROTULOS_DIAMETRO[j] : "leitura"}`}
                              inputMode="decimal"
                              className="h-8 min-w-20"
                              value={v}
                              disabled={!editavel || pendente}
                              onChange={(e) =>
                                setGrade((g) => ({ ...g, [k]: g[k].map((x, y) => (y === j ? e.target.value : x)) }))
                              }
                            />
                          </td>
                        ))}
                        {diametro ? (
                          <>
                            <td className="px-2 py-1.5">{m ? num(m.ovalizacao) : ""}</td>
                            <td className="px-2 py-1.5">{m ? num(m.conicidade) : ""}</td>
                          </>
                        ) : null}
                        <td className="px-2 py-1.5">
                          <Resultado valor={m?.resultado ?? null} medido={!!m} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
      {editavel ? (
        <div>
          <Button onClick={salvar} disabled={pendente || !alterada}>
            {pendente ? "Salvando…" : "Salvar medições"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Resultado({ valor, medido }: { valor: "dentro" | "fora" | null; medido: boolean }) {
  if (!medido) return <span className="text-muted-foreground">—</span>;
  if (valor === null) return <span className="text-muted-foreground">Sem limite</span>;
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs font-semibold",
        valor === "dentro"
          ? "bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200"
          : "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
      )}
    >
      {valor === "dentro" ? "Dentro" : "Fora"}
    </span>
  );
}

type Diag = { diagnostico: string; recomendacoes: string };

export function DiagnosticoForm({
  osId,
  analiseId,
  editavel,
  valores,
}: {
  osId: string;
  analiseId: string;
  editavel: boolean;
  valores: Diag;
}) {
  const form = useForm<Diag>({ defaultValues: valores });
  const { isSubmitting, isDirty } = form.formState;
  async function onSubmit(v: Diag) {
    if (tratarResultado(await salvarDiagnostico({ os_id: osId, analise_id: analiseId, ...v }))) form.reset(v);
  }
  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4" noValidate>
      <fieldset disabled={!editavel || isSubmitting} className="grid gap-4">
        <FormField id="diagnostico" label="Diagnóstico">
          <Textarea id="diagnostico" rows={4} {...form.register("diagnostico")} />
        </FormField>
        <FormField id="recomendacoes" label="Serviços recomendados">
          <Textarea id="recomendacoes" rows={4} {...form.register("recomendacoes")} />
        </FormField>
      </fieldset>
      {editavel ? (
        <div>
          <Button type="submit" size="sm" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? "Salvando…" : "Salvar diagnóstico"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

export function AcoesAnalise({
  osId,
  analiseId,
  status,
  podeConcluir,
  podeReabrir,
}: {
  osId: string;
  analiseId: string;
  status: "em_andamento" | "concluida";
  podeConcluir: boolean;
  podeReabrir: boolean;
}) {
  const [pendente, startTransition] = useTransition();
  if (status === "em_andamento" && podeConcluir) {
    return (
      <Button
        disabled={pendente}
        onClick={() =>
          startTransition(async () => void tratarResultado(await concluirAnalise({ os_id: osId, analise_id: analiseId })))
        }
      >
        Concluir análise
      </Button>
    );
  }
  if (status === "concluida" && podeReabrir) {
    return (
      <Button
        variant="ghost"
        disabled={pendente}
        onClick={() =>
          startTransition(async () => void tratarResultado(await reabrirAnalise({ os_id: osId, analise_id: analiseId })))
        }
      >
        Reabrir análise
      </Button>
    );
  }
  return null;
}
