import type { Metadata } from "next";
import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { uuidSchema } from "@/lib/validation/schemas";
import { NovaOsForm } from "./nova-os-form";
import { listarMotores } from "../actions";

export const metadata: Metadata = { title: "Nova OS" };

export default async function NovaOsPage(props: PageProps<"/os/nova">) {
  await requireEmpresa(["owner", "admin", "atendente", "tecnico"]);
  const sp = await props.searchParams;
  const clienteParam = Array.isArray(sp.cliente) ? sp.cliente[0] : sp.cliente;
  const motorParam = Array.isArray(sp.motor) ? sp.motor[0] : sp.motor;

  let inicial: { cliente: { id: string; nome: string }; motores: Awaited<ReturnType<typeof listarMotores>> } | null =
    null;
  if (clienteParam && uuidSchema.safeParse(clienteParam).success) {
    const supabase = await createClient();
    const { data: c } = await supabase
      .from("clientes")
      .select("id, nome")
      .eq("id", clienteParam)
      .eq("ativo", true)
      .maybeSingle();
    if (c) inicial = { cliente: c, motores: await listarMotores(c.id) };
  }

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/os" className="text-sm text-muted-foreground hover:underline">
          ← Ordens de Serviço
        </Link>
        <h1 className="text-2xl font-semibold">Nova OS</h1>
        <p className="text-sm text-muted-foreground">
          Depois de abrir, você faz a conferência das peças recebidas e as fotos da recepção.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <NovaOsForm
            inicial={inicial}
            motorInicial={inicial?.motores.some((m) => m.id === motorParam) ? motorParam : undefined}
          />
        </CardContent>
      </Card>
    </div>
  );
}
