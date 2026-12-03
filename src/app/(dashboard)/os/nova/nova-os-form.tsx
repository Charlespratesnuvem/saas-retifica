"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/form-field";
import { tratarResultado } from "@/lib/form";
import { formatarDocumento } from "@/lib/validation/clientes";
import { novaOsSchema, type NovaOsInput } from "@/lib/validation/os";
import { buscarClientes, criarOs, listarMotores, type ClienteBusca, type MotorBusca } from "../actions";

type Props = {
  inicial: { cliente: { id: string; nome: string }; motores: MotorBusca[] } | null;
  motorInicial?: string;
};

export function NovaOsForm({ inicial, motorInicial }: Props) {
  const router = useRouter();
  const [cliente, setCliente] = useState(inicial?.cliente ?? null);
  const [motores, setMotores] = useState<MotorBusca[]>(inicial?.motores ?? []);
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<ClienteBusca[]>([]);
  const [buscando, startBusca] = useTransition();
  const ultimaBusca = useRef(0);

  const form = useForm<NovaOsInput, unknown, z.output<typeof novaOsSchema>>({
    resolver: zodResolver(novaOsSchema),
    defaultValues: {
      cliente_id: inicial?.cliente.id ?? "",
      motor_id: motorInicial ?? (inicial?.motores.length === 1 ? inicial.motores[0].id : ""),
      relato_cliente: "",
      km_motor: "",
      previsao_entrega: "",
    },
  });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (cliente || busca.trim().length < 2) return;
    const id = ++ultimaBusca.current;
    const t = setTimeout(() => {
      startBusca(async () => {
        const r = await buscarClientes(busca);
        if (id === ultimaBusca.current) setResultados(r);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [busca, cliente]);

  async function escolherCliente(c: ClienteBusca) {
    setCliente({ id: c.id, nome: c.nome });
    setResultados([]);
    form.setValue("cliente_id", c.id, { shouldValidate: true });
    form.setValue("motor_id", "");
    setMotores(await listarMotores(c.id));
  }

  // Com um único motor, já deixa escolhido. Roda depois que as opções
  // existem no select; antes disso o navegador ignoraria o valor.
  useEffect(() => {
    if (motores.length === 1 && !form.getValues("motor_id")) {
      form.setValue("motor_id", motores[0].id, { shouldValidate: true });
    }
  }, [motores, form]);

  function trocarCliente() {
    setCliente(null);
    setMotores([]);
    setBusca("");
    form.setValue("cliente_id", "");
    form.setValue("motor_id", "");
  }

  async function onSubmit() {
    const resultado = await criarOs(form.getValues());
    if (tratarResultado(resultado, form.setError) && resultado.ok && resultado.data) {
      router.push(`/os/${resultado.data.id}`);
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-5" noValidate>
      <input type="hidden" {...form.register("cliente_id")} />

      <div className="grid gap-2">
        <span className="text-sm font-medium">1. Cliente</span>
        {cliente ? (
          <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
            <span className="font-medium" data-testid="cliente-escolhido">
              {cliente.nome}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={trocarCliente}>
              Trocar
            </Button>
          </div>
        ) : (
          <div className="grid gap-2">
            <Input
              id="busca-cliente"
              aria-label="Buscar cliente"
              placeholder="Digite nome, CPF/CNPJ ou WhatsApp"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              autoComplete="off"
            />
            {busca.trim().length >= 2 ? (
              <ul className="divide-y rounded-md border" aria-label="Clientes encontrados">
                {resultados.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                      onClick={() => void escolherCliente(c)}
                    >
                      <span className="font-medium">{c.nome}</span>
                      <span className="text-muted-foreground">{formatarDocumento(c.cpf_cnpj)}</span>
                    </button>
                  </li>
                ))}
                {!buscando && resultados.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-muted-foreground">
                    Nenhum cliente encontrado.{" "}
                    <Link href="/clientes/novo" className="underline">
                      Cadastrar cliente
                    </Link>
                  </li>
                ) : null}
              </ul>
            ) : null}
            {errors.cliente_id ? (
              <p role="alert" className="text-sm text-destructive">
                {errors.cliente_id.message}
              </p>
            ) : null}
          </div>
        )}
      </div>

      <FormField id="motor_id" label="2. Motor" error={errors.motor_id?.message}>
        <NativeSelect id="motor_id" disabled={!cliente} {...form.register("motor_id")}>
          <option value="">{cliente ? "Escolha o motor" : "Escolha o cliente primeiro"}</option>
          {motores.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {cliente && motores.length === 0 ? (
        <p className="-mt-3 text-sm text-muted-foreground">
          Este cliente não tem motor cadastrado.{" "}
          <Link href={`/clientes/${cliente.id}?aba=motores`} className="underline">
            Cadastrar motor
          </Link>
        </p>
      ) : null}

      <fieldset disabled={isSubmitting} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">3. Entrada</legend>
        <div className="sm:col-span-2">
          <FormField id="relato_cliente" label="Relato do cliente" error={errors.relato_cliente?.message}>
            <Textarea
              id="relato_cliente"
              placeholder="O que o cliente contou sobre o motor: barulho, consumo de óleo, superaquecimento…"
              {...form.register("relato_cliente")}
            />
          </FormField>
        </div>
        <FormField id="km_motor" label="Quilometragem na entrada" error={errors.km_motor?.message}>
          <Input id="km_motor" inputMode="numeric" {...form.register("km_motor")} />
        </FormField>
        <FormField id="previsao_entrega" label="Previsão de entrega" error={errors.previsao_entrega?.message}>
          <Input id="previsao_entrega" type="date" {...form.register("previsao_entrega")} />
        </FormField>
      </fieldset>

      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Abrindo…" : "Abrir OS"}
        </Button>
      </div>
    </form>
  );
}
