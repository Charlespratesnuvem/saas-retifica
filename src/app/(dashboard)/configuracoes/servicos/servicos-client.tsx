"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { moeda } from "@/lib/vendas";
import { numeroBr, servicoSchema, type ServicoInput } from "@/lib/validation/vendas";
import type { GrupoOpcao } from "../../estoque/peca-form";
import { definirServicoAtivo, salvarServico } from "./actions";

export type ServicoLinha = { id: string; ativo: boolean; valores: ServicoInput };

export const SERVICO_VAZIO: ServicoInput = {
  codigo: "",
  descricao: "",
  unidade: "un",
  preco: "",
  preco_oficina: "",
  preco_frotista: "",
  grupo_fiscal_id: "",
};

function ServicoForm({ id, valores, grupos, aoFechar }: { id?: string; valores: ServicoInput; grupos: GrupoOpcao[]; aoFechar?: () => void }) {
  const form = useForm<ServicoInput, unknown, z.output<typeof servicoSchema>>({
    resolver: zodResolver(servicoSchema),
    defaultValues: valores,
  });
  const { errors, isSubmitting } = form.formState;
  const p = id ? `servico-${id}-` : "servico-novo-";

  async function onSubmit() {
    if (tratarResultado(await salvarServico(id ?? null, form.getValues()), form.setError)) {
      if (!id) form.reset(SERVICO_VAZIO);
      aoFechar?.();
    }
  }

  const campo = (nome: keyof ServicoInput, label: string, props?: React.ComponentProps<"input">, hint?: string) => (
    <FormField id={p + nome} label={label} error={errors[nome]?.message} hint={hint}>
      <Input id={p + nome} aria-invalid={!!errors[nome]} {...props} {...form.register(nome)} />
    </FormField>
  );

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-6" noValidate>
      <fieldset disabled={isSubmitting} className="contents">
        <div className="sm:col-span-3">{campo("descricao", "Descrição")}</div>
        <div className="sm:col-span-2">{campo("codigo", "Código (opcional)")}</div>
        {campo("unidade", "Unidade")}
        <div className="sm:col-span-2">{campo("preco", "Cliente final (R$)", { inputMode: "decimal" })}</div>
        <div className="sm:col-span-2">
          {campo("preco_oficina", "Oficina parceira (R$)", { inputMode: "decimal" }, "Vazio = preço do cliente final")}
        </div>
        <div className="sm:col-span-2">
          {campo("preco_frotista", "Frotista / Indústria (R$)", { inputMode: "decimal" }, "Vazio = preço do cliente final")}
        </div>
        <div className="sm:col-span-6">
          <FormField id={p + "grupo_fiscal_id"} label="Grupo fiscal" error={errors.grupo_fiscal_id?.message}>
            <NativeSelect id={p + "grupo_fiscal_id"} {...form.register("grupo_fiscal_id")}>
              <option value="">Padrão ({grupos.find((g) => g.padrao)?.nome ?? "nenhum"})</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
      </fieldset>
      <div className="flex gap-2 sm:col-span-6">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Salvando…" : id ? "Salvar serviço" : "Cadastrar serviço"}
        </Button>
        {aoFechar ? (
          <Button type="button" variant="ghost" onClick={aoFechar}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export function NovoServico({ grupos }: { grupos: GrupoOpcao[] }) {
  return <ServicoForm grupos={grupos} valores={SERVICO_VAZIO} />;
}

function preco(v: string | number | undefined) {
  const n = numeroBr(v ?? null);
  return n === null || Number.isNaN(n) ? null : moeda(n);
}

export function ServicoItem({ servico, grupos, podeEditar }: { servico: ServicoLinha; grupos: GrupoOpcao[]; podeEditar: boolean }) {
  const [editando, setEditando] = useState(false);
  const [pendente, startTransition] = useTransition();
  const v = servico.valores;

  if (editando) {
    return (
      <tr>
        <td colSpan={6} className="py-4">
          <ServicoForm id={servico.id} grupos={grupos} valores={v} aoFechar={() => setEditando(false)} />
        </td>
      </tr>
    );
  }

  const base = preco(v.preco);
  return (
    <tr className="border-t">
      <td className="py-2 pr-2">
        <span className="font-medium">{v.descricao}</span>
        {v.codigo ? <span className="text-muted-foreground"> · {v.codigo}</span> : null}
        {!servico.ativo ? (
          <Badge variant="outline" className="ml-2">
            Inativo
          </Badge>
        ) : null}
      </td>
      <td className="py-2 pr-2 text-muted-foreground">{v.unidade}</td>
      <td className="py-2 pr-2 text-right whitespace-nowrap">{base ?? <span className="text-muted-foreground">a definir</span>}</td>
      <td className="py-2 pr-2 text-right whitespace-nowrap">{preco(v.preco_oficina) ?? <span className="text-muted-foreground">{base ? "igual" : "—"}</span>}</td>
      <td className="py-2 pr-2 text-right whitespace-nowrap">{preco(v.preco_frotista) ?? <span className="text-muted-foreground">{base ? "igual" : "—"}</span>}</td>
      <td className="py-2 text-right whitespace-nowrap">
        {podeEditar ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => setEditando(true)} aria-label={`Editar ${v.descricao}`}>
              Editar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pendente}
              onClick={() =>
                startTransition(async () => void tratarResultado(await definirServicoAtivo({ id: servico.id, ativo: !servico.ativo })))
              }
            >
              {servico.ativo ? "Desativar" : "Reativar"}
            </Button>
          </>
        ) : null}
      </td>
    </tr>
  );
}
