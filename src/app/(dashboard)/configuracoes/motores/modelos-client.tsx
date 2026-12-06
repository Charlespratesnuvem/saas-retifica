"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { COMBUSTIVEIS, COMBUSTIVEL_LABEL, modeloMotorSchema, type ModeloMotorInput } from "@/lib/validation/clientes";
import { definirModeloAtivo, salvarModeloMotor } from "./actions";

export type ModeloLinha = { id: string; ativo: boolean; valores: ModeloMotorInput };

const VAZIO: ModeloMotorInput = {
  fabricante: "",
  modelo: "",
  cilindros: "",
  combustivel: "",
  cilindrada_cc: "",
  observacoes: "",
};

function ModeloForm({ id, valores, aoFechar }: { id?: string; valores: ModeloMotorInput; aoFechar?: () => void }) {
  const form = useForm<ModeloMotorInput, unknown, z.output<typeof modeloMotorSchema>>({
    resolver: zodResolver(modeloMotorSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting } = form.formState;
  const p = id ? `modelo-${id}-` : "modelo-novo-";

  // O servidor valida de novo; envia os valores digitados, não os convertidos.
  async function onSubmit() {
    if (tratarResultado(await salvarModeloMotor(id ?? null, form.getValues()), form.setError)) {
      if (!id) form.reset(VAZIO);
      aoFechar?.();
    }
  }

  const campo = (nome: keyof ModeloMotorInput, label: string, props?: React.ComponentProps<"input">) => (
    <FormField id={p + nome} label={label} error={errors[nome]?.message}>
      <Input id={p + nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <fieldset disabled={isSubmitting} className="contents">
        {campo("fabricante", "Fabricante")}
        {campo("modelo", "Modelo")}
        {campo("cilindros", "Cilindros", { inputMode: "numeric" })}
        <FormField id={`${p}combustivel`} label="Combustível" error={errors.combustivel?.message}>
          <NativeSelect id={`${p}combustivel`} {...form.register("combustivel")}>
            <option value="">Não informado</option>
            {COMBUSTIVEIS.map((c) => (
              <option key={c} value={c}>
                {COMBUSTIVEL_LABEL[c]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {campo("cilindrada_cc", "Cilindrada (cc)", { inputMode: "numeric" })}
        {campo("observacoes", "Observações")}
      </fieldset>
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : id ? "Salvar modelo" : "Cadastrar modelo"}
        </Button>
        {id && aoFechar ? (
          <Button type="button" variant="ghost" onClick={aoFechar}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function NovoModelo() {
  return <ModeloForm valores={VAZIO} />;
}

export function ModeloItem({ modelo, podeEditar }: { modelo: ModeloLinha; podeEditar: boolean }) {
  const [editando, setEditando] = useState(false);
  const [pendente, startTransition] = useTransition();
  const v = modelo.valores;

  if (editando) {
    return (
      <li className="py-4">
        <ModeloForm id={modelo.id} valores={v} aoFechar={() => setEditando(false)} />
      </li>
    );
  }

  const combustivel = v.combustivel ? COMBUSTIVEL_LABEL[v.combustivel as keyof typeof COMBUSTIVEL_LABEL] : null;
  const detalhes = [
    v.cilindros && `${v.cilindros} cilindros`,
    combustivel,
    v.cilindrada_cc && `${Number(v.cilindrada_cc).toLocaleString("pt-BR")} cc`,
  ].filter(Boolean);

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="text-sm">
        <div className="font-medium">
          {v.fabricante} {v.modelo}
          {!modelo.ativo ? (
            <Badge variant="outline" className="ml-2">
              Inativo
            </Badge>
          ) : null}
        </div>
        <div className="text-muted-foreground">{detalhes.join(" · ") || "Sem detalhes"}</div>
      </div>
      <div className="flex gap-1">
        <Button asChild variant="ghost" size="sm">
          <Link
            href={`/configuracoes/motores/${modelo.id}`}
            aria-label={`Ficha técnica de ${v.fabricante} ${v.modelo}`}
          >
            Ficha técnica
          </Link>
        </Button>
        {podeEditar ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setEditando(true)}
              aria-label={`Editar ${v.fabricante} ${v.modelo}`}
            >
              Editar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={pendente}
              onClick={() =>
                startTransition(
                  async () => void tratarResultado(await definirModeloAtivo({ id: modelo.id, ativo: !modelo.ativo })),
                )
              }
            >
              {modelo.ativo ? "Desativar" : "Reativar"}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}
