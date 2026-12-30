"use client";

import { useEffect, useRef, useState, useTransition } from "react";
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
import { apenasDigitos, cpfValido, limparDocumento } from "@/lib/validation/documentos";
import { formatarDocumento, type ClienteInput, type TipoCliente } from "@/lib/validation/clientes";
import { novaOsSchema, type NovaOsInput } from "@/lib/validation/os";
import { CLIENTE_VAZIO, ClienteForm } from "../../clientes/cliente-form";
import { NovoMotor, type Modelo } from "../../clientes/[id]/motores-client";
import type { AutorizacaoInput } from "@/lib/validation/quadro";
import { enviarFotos } from "../enviar-fotos";
import { AUTORIZACAO_VAZIA, ServicosAutorizados, type ServicoOpcao } from "./servicos-autorizados";
import { avancarOs, buscarClientes, criarOs, listarMotores, type ClienteBusca, type MotorBusca } from "../actions";

type Props = {
  inicial: { cliente: { id: string; nome: string; tipo: TipoCliente }; motores: MotorBusca[] } | null;
  motorInicial?: string;
  modelos: Modelo[];
  servicos: ServicoOpcao[];
  /** Só o balcão abre OS com serviço já autorizado. */
  podeAutorizar: boolean;
  usaNumeroExterno: boolean;
  podeCadastrar: boolean;
};

/** Aproveita o que foi digitado na busca: documento, telefone ou nome. */
function clienteDaBusca(busca: string): ClienteInput {
  const doc = limparDocumento(busca);
  const digitos = apenasDigitos(busca);
  const soNumeros = digitos.length > 0 && !/[A-Za-zÀ-ú]/.test(busca);
  const cnpj = doc.length === 14 && /^\d{2}$/.test(doc.slice(12)) && /\d/.test(doc.slice(0, 8)) && !/\s/.test(busca.trim());
  const cpf = soNumeros && cpfValido(digitos);
  return {
    ...CLIENTE_VAZIO,
    tipo: cnpj ? "oficina_parceira" : "pf",
    cpf_cnpj: cnpj || cpf ? busca.trim() : "",
    whatsapp: soNumeros && !cpf && !cnpj && digitos.length >= 10 ? busca.trim() : "",
    nome: soNumeros || cnpj ? "" : busca.trim(),
  };
}

export function NovaOsForm({ inicial, motorInicial, modelos, servicos, podeAutorizar, usaNumeroExterno, podeCadastrar }: Props) {
  const router = useRouter();
  const [cliente, setCliente] = useState(inicial?.cliente ?? null);
  const [motores, setMotores] = useState<MotorBusca[]>(inicial?.motores ?? []);
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<ClienteBusca[]>([]);
  const [novoCliente, setNovoCliente] = useState(false);
  const [novoMotor, setNovoMotor] = useState(false);
  const [buscando, startBusca] = useTransition();
  const ultimaBusca = useRef(0);
  const [autorizada, setAutorizada] = useState(false);
  const [autorizacao, setAutorizacao] = useState<AutorizacaoInput>(AUTORIZACAO_VAZIA);
  const [errosAut, setErrosAut] = useState<Record<string, string | undefined>>({});
  const [fotos, setFotos] = useState<File[]>([]);

  const form = useForm<NovaOsInput, unknown, z.output<typeof novaOsSchema>>({
    resolver: zodResolver(novaOsSchema),
    defaultValues: {
      cliente_id: inicial?.cliente.id ?? "",
      motor_id: motorInicial ?? (inicial?.motores.length === 1 ? inicial.motores[0].id : ""),
      relato_cliente: "",
      km_motor: "",
      previsao_entrega: "",
      numero_externo: "",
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
    setCliente({ id: c.id, nome: c.nome, tipo: c.tipo });
    setResultados([]);
    form.setValue("cliente_id", c.id, { shouldValidate: true });
    form.setValue("motor_id", "");
    setMotores(await listarMotores(c.id));
  }

  function clienteCriado(c: { id: string; nome: string; tipo: TipoCliente }) {
    setCliente(c);
    setNovoCliente(false);
    setMotores([]);
    form.setValue("cliente_id", c.id, { shouldValidate: true });
    form.setValue("motor_id", "");
  }

  const motorNovo = useRef<string>(undefined);
  async function motorCriado(id?: string) {
    if (!cliente) return;
    motorNovo.current = id;
    setMotores(await listarMotores(cliente.id));
    setNovoMotor(false);
  }

  // Com um único motor, já deixa escolhido. Roda depois que as opções
  // existem no select; antes disso o navegador ignoraria o valor.
  useEffect(() => {
    const id = motorNovo.current ?? (motores.length === 1 && !form.getValues("motor_id") ? motores[0].id : undefined);
    if (id && motores.some((m) => m.id === id)) form.setValue("motor_id", id, { shouldValidate: true });
    motorNovo.current = undefined;
  }, [motores, form]);

  function trocarCliente() {
    setCliente(null);
    setMotores([]);
    setBusca("");
    setNovoMotor(false);
    form.setValue("cliente_id", "");
    form.setValue("motor_id", "");
  }

  async function onSubmit() {
    if (autorizada && !fotos.length) {
      setErrosAut({ fotos: "Tire ou escolha pelo menos 1 foto da peça" });
      return;
    }
    const resultado = await criarOs(form.getValues(), autorizada ? autorizacao : undefined);
    setErrosAut(resultado.ok ? {} : Object.fromEntries(Object.entries(resultado.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]])));
    if (!tratarResultado(resultado, form.setError) || !resultado.ok || !resultado.data) return;
    const { id } = resultado.data;
    // Se a foto falhar, a OS fica na recepção e é liberada pela página dela.
    if (autorizada && (await enviarFotos(id, "recepcao", fotos))) {
      const r = await avancarOs({ os_id: id, para: "aprovada" });
      tratarResultado(r.ok ? { ok: true, message: "OS aberta e liberada para a usinagem." } : r);
    }
    router.push(`/os/${id}`);
  }

  return (
    <div className="grid gap-5">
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
        ) : novoCliente ? (
          <section aria-label="Novo cliente" className="grid gap-4 rounded-md border p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Novo cliente</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setNovoCliente(false)}>
                Voltar à busca
              </Button>
            </div>
            <ClienteForm valores={clienteDaBusca(busca)} aoCriar={clienteCriado} />
          </section>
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
                  <li className="px-3 py-2 text-sm text-muted-foreground">Nenhum cliente encontrado.</li>
                ) : null}
              </ul>
            ) : null}
            {podeCadastrar ? (
              <div>
                <Button type="button" variant="outline" size="sm" onClick={() => setNovoCliente(true)}>
                  Cadastrar novo cliente
                </Button>
              </div>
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
      {cliente && podeCadastrar ? (
        novoMotor || motores.length === 0 ? (
          <section aria-label="Novo motor" className="grid gap-4 rounded-md border p-4">
            <span className="text-sm font-medium">Novo motor</span>
            <NovoMotor clienteId={cliente.id} modelos={modelos} aoCriar={(id) => void motorCriado(id)} />
          </section>
        ) : (
          <div className="-mt-3">
            <Button type="button" variant="outline" size="sm" onClick={() => setNovoMotor(true)}>
              Cadastrar outro motor
            </Button>
          </div>
        )
      ) : cliente && motores.length === 0 ? (
        <p className="-mt-3 text-sm text-muted-foreground">Este cliente não tem motor cadastrado. Peça ao atendente para cadastrar.</p>
      ) : null}

      <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-5" noValidate>
        {podeAutorizar ? (
          <fieldset disabled={isSubmitting} className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">3. O cliente já autorizou o serviço?</legend>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="tipo-entrada" className="mt-1" checked={!autorizada} onChange={() => setAutorizada(false)} />
              <span>Não. A peça passa por lavação, análise e orçamento.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="tipo-entrada" className="mt-1" checked={autorizada} onChange={() => setAutorizada(true)} />
              <span>Sim, já veio com o serviço definido e autorizado. Vai direto para a usinagem.</span>
            </label>
            {autorizada ? (
              <ServicosAutorizados
                valor={autorizacao}
                aoMudar={setAutorizacao}
                servicos={servicos}
                tipoCliente={cliente?.tipo ?? "pf"}
                erros={errosAut}
                aoEscolherFotos={setFotos}
              />
            ) : null}
          </fieldset>
        ) : null}
        <fieldset disabled={isSubmitting} className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-medium">{podeAutorizar ? "4" : "3"}. Entrada</legend>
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
          {usaNumeroExterno ? (
            <FormField id="numero_externo" label="Número no Master Key (opcional)" error={errors.numero_externo?.message}>
              <Input id="numero_externo" maxLength={20} {...form.register("numero_externo")} />
            </FormField>
          ) : null}
        </fieldset>

        <div>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Abrindo…" : "Abrir OS"}
          </Button>
        </div>
      </form>
    </div>
  );
}
