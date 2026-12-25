"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { formatarPlaca, motorSchema, type MotorInput } from "@/lib/validation/clientes";
import { atualizarMotor, criarMotor } from "../actions";

export type Modelo = { id: string; nome: string };
export type MotorLinha = { id: string; titulo: string; valores: MotorInput };

function MotorForm({
  id,
  valores,
  modelos,
  aoSalvar,
  rotulo = "Cadastrar motor",
}: {
  id?: string;
  valores: MotorInput;
  modelos: Modelo[];
  aoSalvar?: (id?: string) => void;
  rotulo?: string;
}) {
  const form = useForm<MotorInput, unknown, z.output<typeof motorSchema>>({
    resolver: zodResolver(motorSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting } = form.formState;
  const p = id ? `motor-${id}-` : "motor-novo-";

  // O servidor valida de novo; envia os valores digitados, não os convertidos.
  async function onSubmit() {
    const values = form.getValues();
    if (id) {
      if (tratarResultado(await atualizarMotor(id, values), form.setError)) aoSalvar?.();
      return;
    }
    const resultado = await criarMotor(values);
    if (tratarResultado(resultado, form.setError) && resultado.ok) {
      form.reset(valores);
      aoSalvar?.(resultado.data?.id);
    }
  }

  const campo = (nome: keyof MotorInput, label: string, props?: React.ComponentProps<"input">) => (
    <FormField id={p + nome} label={label} error={errors[nome]?.message}>
      <Input id={p + nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <fieldset disabled={isSubmitting} className="contents">
        <div className="sm:col-span-2">
          <FormField id={`${p}modelo`} label="Modelo do motor" error={errors.modelo_motor_id?.message}>
            <NativeSelect id={`${p}modelo`} {...form.register("modelo_motor_id")}>
              <option value="">Outro (descrever abaixo)</option>
              {modelos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <div className="sm:col-span-2">{campo("descricao", "Descrição", { placeholder: "Ex.: AP 1.8 com cabeçote retrabalhado" })}</div>
        {campo("numero_motor", "Número do motor")}
        {campo("numero_serie", "Número de série")}
        {campo("aplicacao", "Aplicação (veículo ou equipamento)")}
        {campo("placa", "Placa", { autoCapitalize: "characters" })}
        {campo("km_atual", "Quilometragem", { inputMode: "numeric" })}
        <div className="sm:col-span-2">
          <FormField id={`${p}obs`} label="Observações" error={errors.observacoes?.message}>
            <Textarea id={`${p}obs`} {...form.register("observacoes")} />
          </FormField>
        </div>
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : id ? "Salvar motor" : rotulo}
        </Button>
        {id && aoSalvar ? (
          <Button type="button" variant="ghost" onClick={() => aoSalvar()}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function NovoMotor({
  clienteId,
  modelos,
  aoCriar,
}: {
  clienteId: string;
  modelos: Modelo[];
  aoCriar?: (id?: string) => void;
}) {
  return (
    <MotorForm
      aoSalvar={aoCriar}
      modelos={modelos}
      valores={{
        cliente_id: clienteId,
        modelo_motor_id: "",
        descricao: "",
        numero_motor: "",
        numero_serie: "",
        aplicacao: "",
        placa: "",
        km_atual: "",
        observacoes: "",
      }}
    />
  );
}

export function MotorItem({
  motor,
  modelos,
  podeEditar,
}: {
  motor: MotorLinha;
  modelos: Modelo[];
  podeEditar: boolean;
}) {
  const [editando, setEditando] = useState(false);
  const v = motor.valores;
  const detalhes = [
    v.numero_motor && `Nº ${v.numero_motor}`,
    v.aplicacao,
    v.placa && `Placa ${formatarPlaca(v.placa)}`,
    v.km_atual && `${Number(v.km_atual).toLocaleString("pt-BR")} km`,
  ].filter(Boolean);

  if (editando) {
    return (
      <li className="py-4">
        <MotorForm id={motor.id} valores={v} modelos={modelos} aoSalvar={() => setEditando(false)} />
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="text-sm">
        <div className="font-medium">{motor.titulo}</div>
        <div className="text-muted-foreground">{detalhes.join(" · ") || "Sem identificação adicional"}</div>
      </div>
      {podeEditar ? (
        <Button variant="ghost" size="sm" onClick={() => setEditando(true)} aria-label={`Editar ${motor.titulo}`}>
          Editar
        </Button>
      ) : null}
    </li>
  );
}
