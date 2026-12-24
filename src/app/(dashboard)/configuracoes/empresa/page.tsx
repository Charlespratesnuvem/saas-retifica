import { Suspense } from "react";
import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmpresaCompletaForm } from "./empresa-completa-form";

export const metadata: Metadata = { title: "Dados da empresa" };

export default function EmpresaPage() {
  return (
    <div className="grid max-w-3xl gap-6">
      <h1 className="text-2xl font-semibold">Dados da empresa</h1>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cadastro</CardTitle>
          <CardDescription>
            Razão social, CNPJ, endereço e código IBGE saem nas notas fiscais. Inscrições e tributação ficam em Configuração fiscal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<p className="text-sm text-muted-foreground">Carregando…</p>}>
            <Formulario />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  );
}

async function Formulario() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const { data: t } = await supabase
    .from("tenants")
    .select(
      "nome_fantasia, razao_social, cnpj, telefone, email, cep, logradouro, numero, complemento, bairro, cidade, uf, codigo_ibge",
    )
    .eq("id", ctx.empresa.id)
    .single();

  if (!t) return <p className="text-sm text-destructive">Não foi possível carregar a empresa.</p>;

  const podeEditar = ctx.papel === "owner" || ctx.papel === "admin";
  const v = (s: string | null) => s ?? "";

  return (
    <EmpresaCompletaForm
      podeEditar={podeEditar}
      valores={{
        nome_fantasia: t.nome_fantasia,
        razao_social: v(t.razao_social),
        cnpj: v(t.cnpj),
        telefone: v(t.telefone),
        email: v(t.email),
        cep: v(t.cep),
        logradouro: v(t.logradouro),
        numero: v(t.numero),
        complemento: v(t.complemento),
        bairro: v(t.bairro),
        cidade: v(t.cidade),
        uf: v(t.uf),
        codigo_ibge: v(t.codigo_ibge),
      }}
    />
  );
}
