"use client";

import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { atualizarDadosOs } from "../actions";

type Valores = { relato_cliente: string; previsao_entrega: string; numero_externo: string };

export function DadosOsForm({ osId, valores, podeEditar, usaNumeroExterno }: { osId: string; valores: Valores; podeEditar: boolean; usaNumeroExterno: boolean }) {
  const form = useForm<Valores>({ defaultValues: valores });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit(v: Valores) {
    if (tratarResultado(await atualizarDadosOs({ os_id: osId, ...v }), form.setError)) form.reset(v);
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-[1fr_200px]" noValidate>
      <fieldset disabled={!podeEditar || isSubmitting} className="contents">
        <FormField id="os-relato" label="Relato do cliente" error={errors.relato_cliente?.message}>
          <Textarea id="os-relato" {...form.register("relato_cliente")} />
        </FormField>
        <FormField id="os-previsao" label="Previsão de entrega" error={errors.previsao_entrega?.message}>
          <Input id="os-previsao" type="date" {...form.register("previsao_entrega")} />
        </FormField>
        {usaNumeroExterno ? (
          <FormField id="os-externo" label="Número no Master Key" error={errors.numero_externo?.message}>
            <Input id="os-externo" maxLength={20} {...form.register("numero_externo")} />
          </FormField>
        ) : null}
      </fieldset>
      {podeEditar ? (
        <div>
          <Button type="submit" size="sm" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
