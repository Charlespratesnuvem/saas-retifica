import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { lerQuadroConfig } from "@/lib/quadro-config";
import type { TipoCliente } from "@/lib/validation/clientes";
import { uuidSchema } from "@/lib/validation/schemas";
import { podeCadastrar } from "../../clientes/permissoes";
import { NovaOsForm } from "./nova-os-form";
import type { ServicoOpcao } from "./servicos-autorizados";
import { listarMotores } from "../actions";

export const metadata: Metadata = { title: "Nova OS" };

export default async function NovaOsPage(props: PageProps<"/os/nova">) {
  const ctx = await requireEmpresa(["owner", "admin", "atendente", "tecnico"]);
  const sp = await props.searchParams;
  const clienteParam = Array.isArray(sp.cliente) ? sp.cliente[0] : sp.cliente;
  const motorParam = Array.isArray(sp.motor) ? sp.motor[0] : sp.motor;

  let inicial: { cliente: { id: string; nome: string; tipo: TipoCliente }; motores: Awaited<ReturnType<typeof listarMotores>> } | null =
    null;
  const supabase = await createClient();
  const [{ data: modelos }, { data: servicos }, quadro] = await Promise.all([
    supabase.from("modelos_motor").select("id, fabricante, modelo").eq("ativo", true).order("fabricante").order("modelo"),
    supabase.from("servicos").select("id, descricao, preco, preco_oficina, preco_frotista").eq("ativo", true).order("descricao"),
    lerQuadroConfig(),
  ]);
  if (clienteParam && uuidSchema.safeParse(clienteParam).success) {
    const { data: c } = await supabase
      .from("clientes")
      .select("id, nome, tipo")
      .eq("id", clienteParam)
      .eq("ativo", true)
      .maybeSingle();
    if (c) inicial = { cliente: c as { id: string; nome: string; tipo: TipoCliente }, motores: await listarMotores(c.id) };
  }

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/os" className="text-sm text-muted-foreground hover:underline">
          ← Ordens de Serviço
        </Link>
        <h1 className="text-2xl font-semibold">Nova OS</h1>
        <p className="text-sm text-muted-foreground">
          Cliente, motor e entrada na mesma tela. Se o cliente já autorizou o serviço, a peça vai direto para a usinagem.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <NovaOsForm
            inicial={inicial}
            modelos={(modelos ?? []).map((m) => ({ id: m.id, nome: `${m.fabricante} ${m.modelo}` }))}
            servicos={(servicos ?? []) as ServicoOpcao[]}
            podeAutorizar={["owner", "admin", "atendente"].includes(ctx.papel)}
            usaNumeroExterno={quadro.usa_numero_externo}
            podeCadastrar={podeCadastrar(ctx.papel)}
            motorInicial={inicial?.motores.some((m) => m.id === motorParam) ? motorParam : undefined}
          />
        </CardContent>
      </Card>
    </div>
  );
}
