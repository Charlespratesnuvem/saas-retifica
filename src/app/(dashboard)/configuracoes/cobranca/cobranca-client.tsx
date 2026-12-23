"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { conectarSchema, type ConectarInput } from "@/lib/validation/financeiro";
import { conectarCobranca, desconectarCobranca, religarAvisos } from "./actions";

export function Conectar({ provedores }: { provedores: { id: string; nome: string }[] }) {
  const vazio = { provedor: provedores[0].id, chave: "" };
  const form = useForm<ConectarInput, unknown, z.output<typeof conectarSchema>>({
    resolver: zodResolver(conectarSchema),
    defaultValues: vazio,
  });
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      onSubmit={form.handleSubmit(async () => {
        if (tratarResultado(await conectarCobranca(form.getValues()), form.setError)) form.reset(vazio);
      })}
      className="grid gap-3"
      noValidate
      aria-label="Conectar serviço de cobrança"
    >
      <FormField id="cob-provedor" label="Serviço">
        <NativeSelect id="cob-provedor" {...form.register("provedor")}>
          {provedores.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        id="cob-chave"
        label="Chave de API"
        error={errors.chave?.message}
        hint="Guardada cifrada; ninguém consegue vê-la depois. A chave do ambiente de testes também funciona."
      >
        <Input id="cob-chave" type="password" autoComplete="off" spellCheck={false} {...form.register("chave")} />
      </FormField>
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Conectando…" : "Conectar"}
        </Button>
      </div>
    </form>
  );
}

export function ContaConectada({
  provedor,
  conta,
  teste,
  avisosLigados,
}: {
  provedor: string;
  conta: string | null;
  teste: boolean;
  avisosLigados: boolean;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [pendente, startTransition] = useTransition();
  return (
    <Card data-testid="conta-conectada">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {provedor} conectado
          {teste ? <Badge variant="outline">Ambiente de testes</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p>{conta}</p>
        <p className={avisosLigados ? "text-muted-foreground" : "font-medium text-destructive"}>
          {avisosLigados
            ? "Baixa automática ligada."
            : "Baixa automática desligada: os pagamentos não vão aparecer sozinhos."}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {!avisosLigados ? (
            <Button size="sm" disabled={pendente} onClick={() => startTransition(async () => void tratarResultado(await religarAvisos()))}>
              Ligar baixa automática
            </Button>
          ) : null}
          {confirmar ? (
            <>
              <span>Desconectar? Não será possível criar nem cancelar cobranças.</span>
              <Button
                variant="destructive"
                size="sm"
                disabled={pendente}
                onClick={() =>
                  startTransition(async () => {
                    if (tratarResultado(await desconectarCobranca())) setConfirmar(false);
                  })
                }
              >
                Desconectar
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirmar(false)}>
                Voltar
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setConfirmar(true)}>
              Desconectar conta
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
