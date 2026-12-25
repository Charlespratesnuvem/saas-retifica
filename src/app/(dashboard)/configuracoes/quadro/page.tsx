import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent } from "@/components/ui/card";
import { lerQuadroConfig } from "@/lib/quadro-config";
import { moeda } from "@/lib/vendas";
import { QuadroForm } from "./quadro-form";

export const metadata: Metadata = { title: "Configurar quadro" };

export default async function QuadroConfigPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const [config, { data }] = await Promise.all([
    lerQuadroConfig(),
    supabase.from("servicos").select("id, descricao, preco").eq("ativo", true).order("descricao"),
  ]);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Quadro de produção</h1>
        <p className="text-sm text-muted-foreground">Etapas, prazos para ligar e o que é cobrado quando o cliente não autoriza.</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <QuadroForm
            config={config}
            servicos={(data ?? []).map((s) => ({ id: s.id, descricao: s.descricao, preco: s.preco === null ? "sem preço" : moeda(s.preco) }))}
            podeEditar={["owner", "admin"].includes(ctx.papel)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
