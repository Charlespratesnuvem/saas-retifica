"use client";

import { useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import {
  TIPOS_MEDIDA,
  TIPO_MEDIDA_LABEL,
  UNIDADES,
  toleranciaSchema,
  type ToleranciaInput,
} from "@/lib/validation/analise";
import { criarFichaPadrao, definirToleranciaAtiva, salvarTolerancia } from "./actions";

export type Tolerancia = { id: string; ativo: boolean; valores: ToleranciaInput };

function ToleranciaForm({ id, valores, aoSalvar }: { id?: string; valores: ToleranciaInput; aoSalvar?: () => void }) {
  const form = useForm<ToleranciaInput, unknown, z.output<typeof toleranciaSchema>>({
    resolver: zodResolver(toleranciaSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  const tipo = useWatch({ control: form.control, name: "tipo" });
  const p = id ? `tol-${id}-` : "tol-nova-";

  async function onSubmit() {
    const v = form.getValues();
    if (tratarResultado(await salvarTolerancia(id ?? null, v), form.setError)) {
      form.reset(id ? v : valores);
      aoSalvar?.();
    }
  }

  const campo = (nome: keyof ToleranciaInput, label: string, props?: React.ComponentProps<"input">) => (
    <FormField id={p + nome} label={label} error={errors[nome]?.message}>
      <Input id={p + nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );
  const dec = { inputMode: "decimal" as const, placeholder: "—" };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3" noValidate>
      <fieldset disabled={isSubmitting} className="grid gap-3 sm:grid-cols-4">
        {campo("componente", "Componente")}
        {campo("medida", "Medida")}
        <FormField id={`${p}tipo`} label="Tipo" error={errors.tipo?.message}>
          <NativeSelect id={`${p}tipo`} {...form.register("tipo")}>
            {TIPOS_MEDIDA.map((t) => (
              <option key={t} value={t}>
                {TIPO_MEDIDA_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField id={`${p}unidade`} label="Unidade" error={errors.unidade?.message}>
            <NativeSelect id={`${p}unidade`} {...form.register("unidade")}>
              {UNIDADES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {campo("posicoes", "Posições", { inputMode: "numeric" })}
        </div>
        {campo("valor_nominal", "Nominal", dec)}
        {campo("minimo", "Mínimo", dec)}
        {campo("maximo", "Máximo", dec)}
        {tipo === "diametro" ? (
          <div className="grid grid-cols-2 gap-3">
            {campo("max_ovalizacao", "Ovaliz. máx.", dec)}
            {campo("max_conicidade", "Conic. máx.", dec)}
          </div>
        ) : (
          <div />
        )}
      </fieldset>
      <div>
        <Button type="submit" size="sm" disabled={isSubmitting || (!!id && !isDirty)}>
          {isSubmitting ? "Salvando…" : id ? "Salvar medida" : "Adicionar medida"}
        </Button>
      </div>
    </form>
  );
}

export function NovaTolerancia({ modeloId, posicoesPadrao }: { modeloId: string; posicoesPadrao: number }) {
  return (
    <ToleranciaForm
      valores={{
        modelo_motor_id: modeloId,
        componente: "",
        medida: "",
        tipo: "simples",
        unidade: "mm",
        posicoes: String(posicoesPadrao),
        valor_nominal: "",
        minimo: "",
        maximo: "",
        max_ovalizacao: "",
        max_conicidade: "",
      }}
    />
  );
}

export function LinhaTolerancia({ tolerancia, podeEditar }: { tolerancia: Tolerancia; podeEditar: boolean }) {
  const [pendente, startTransition] = useTransition();
  const v = tolerancia.valores;
  return (
    <li className="grid gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">
          {v.componente} · {v.medida}
          {!tolerancia.ativo ? (
            <Badge variant="outline" className="ml-2">
              Inativa
            </Badge>
          ) : null}
        </span>
        {podeEditar ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pendente}
            onClick={() =>
              startTransition(
                async () =>
                  void tratarResultado(
                    await definirToleranciaAtiva({
                      id: tolerancia.id,
                      modelo_motor_id: v.modelo_motor_id,
                      ativo: !tolerancia.ativo,
                    }),
                  ),
              )
            }
          >
            {tolerancia.ativo ? "Desativar" : "Reativar"}
          </Button>
        ) : null}
      </div>
      {podeEditar ? (
        <ToleranciaForm id={tolerancia.id} valores={v} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {v.posicoes} posições · mín. {v.minimo || "—"} · máx. {v.maximo || "—"} {v.unidade}
        </p>
      )}
    </li>
  );
}

export function CriarFichaPadrao({ modeloId }: { modeloId: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <div>
      <Button
        disabled={pendente}
        onClick={() => startTransition(async () => void tratarResultado(await criarFichaPadrao(modeloId)))}
      >
        Criar ficha padrão
      </Button>
      <p className="mt-2 text-xs">
        Cria as medidas usuais (cilindros, munhões, moentes, folgas, empenamento e altura do cabeçote) sem valores.
      </p>
    </div>
  );
}
