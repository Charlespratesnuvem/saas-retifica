"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import {
  ajusteSchema,
  entradaManualSchema,
  type AjusteInput,
  type EntradaManualInput,
} from "@/lib/validation/estoque";
import { ajustarEstoque, definirPecaAtiva, lancarEntradaManual } from "../../actions";

export function EntradaManual({ pecaId, unidade }: { pecaId: string; unidade: string }) {
  const form = useForm<EntradaManualInput, unknown, z.output<typeof entradaManualSchema>>({
    resolver: zodResolver(entradaManualSchema),
    defaultValues: { peca_id: pecaId, quantidade: "", custo: "", observacao: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit() {
    if (tratarResultado(await lancarEntradaManual(form.getValues()), form.setError)) {
      form.reset({ peca_id: pecaId, quantidade: "", custo: "", observacao: "" });
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3 sm:grid-cols-2" noValidate aria-label="Entrada manual">
      <FormField id="entrada-qtd" label={`Quantidade (${unidade})`} error={errors.quantidade?.message}>
        <Input id="entrada-qtd" inputMode="decimal" {...form.register("quantidade")} />
      </FormField>
      <FormField id="entrada-custo" label="Custo unitário (R$)" error={errors.custo?.message}>
        <Input id="entrada-custo" inputMode="decimal" {...form.register("custo")} />
      </FormField>
      <div className="sm:col-span-2">
        <FormField id="entrada-obs" label="Observação" error={errors.observacao?.message} hint="Ex.: compra sem nota, devolução de OS">
          <Input id="entrada-obs" {...form.register("observacao")} />
        </FormField>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Lançando…" : "Lançar entrada"}
        </Button>
      </div>
    </form>
  );
}

export function AjusteInventario({ pecaId, unidade }: { pecaId: string; unidade: string }) {
  const form = useForm<AjusteInput, unknown, z.output<typeof ajusteSchema>>({
    resolver: zodResolver(ajusteSchema),
    defaultValues: { peca_id: pecaId, saldo_contado: "", motivo: "" },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit() {
    if (tratarResultado(await ajustarEstoque(form.getValues()), form.setError)) {
      form.reset({ peca_id: pecaId, saldo_contado: "", motivo: "" });
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-3 sm:grid-cols-2" noValidate aria-label="Ajuste de inventário">
      <FormField id="ajuste-saldo" label={`Saldo contado (${unidade})`} error={errors.saldo_contado?.message}>
        <Input id="ajuste-saldo" inputMode="decimal" {...form.register("saldo_contado")} />
      </FormField>
      <FormField id="ajuste-motivo" label="Motivo" error={errors.motivo?.message}>
        <Input id="ajuste-motivo" {...form.register("motivo")} placeholder="Ex.: inventário de dezembro" />
      </FormField>
      <div className="sm:col-span-2">
        <Button type="submit" variant="outline" disabled={isSubmitting}>
          {isSubmitting ? "Ajustando…" : "Ajustar saldo"}
        </Button>
      </div>
    </form>
  );
}

export function AtivoPeca({ id, ativo }: { id: string; ativo: boolean }) {
  const [pendente, startTransition] = useTransition();
  const [confirmar, setConfirmar] = useState(false);
  if (ativo && !confirmar) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setConfirmar(true)}>
        Desativar peça
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      {ativo ? "Desativar? Ela some do orçamento e das buscas." : null}
      <Button
        variant={ativo ? "destructive" : "outline"}
        size="sm"
        disabled={pendente}
        onClick={() =>
          startTransition(async () => {
            if (tratarResultado(await definirPecaAtiva({ id, ativo: !ativo }))) setConfirmar(false);
          })
        }
      >
        {ativo ? "Desativar" : "Reativar peça"}
      </Button>
      {ativo ? (
        <Button variant="ghost" size="sm" onClick={() => setConfirmar(false)}>
          Cancelar
        </Button>
      ) : null}
    </span>
  );
}
