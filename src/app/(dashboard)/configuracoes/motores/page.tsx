import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ModeloItem, NovoModelo, type ModeloLinha } from "./modelos-client";

export const metadata: Metadata = { title: "Modelos de motor" };

export default async function ModelosMotorPage() {
  const ctx = await requireEmpresa();
  const pode = ctx.papel === "owner" || ctx.papel === "admin" || ctx.papel === "tecnico";
  const supabase = await createClient();
  const { data } = await supabase
    .from("modelos_motor")
    .select("id, fabricante, modelo, cilindros, combustivel, cilindrada_cc, observacoes, ativo")
    .order("ativo", { ascending: false })
    .order("fabricante")
    .order("modelo");

  const modelos: ModeloLinha[] = (data ?? []).map((m) => ({
    id: m.id,
    ativo: m.ativo,
    valores: {
      fabricante: m.fabricante,
      modelo: m.modelo,
      cilindros: m.cilindros === null ? "" : String(m.cilindros),
      combustivel: m.combustivel ?? "",
      cilindrada_cc: m.cilindrada_cc === null ? "" : String(m.cilindrada_cc),
      observacoes: m.observacoes ?? "",
    },
  }));

  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Modelos de motor</h1>
        <p className="text-sm text-muted-foreground">
          Catálogo usado no cadastro de motores e, em seguida, nas fichas da Análise Dimensional e Diagnóstico.
        </p>
      </div>
      <Card>
        <CardContent className="pt-6">
          {modelos.length ? (
            <ul className="divide-y">
              {modelos.map((m) => (
                <ModeloItem key={m.id} modelo={m} podeEditar={pode} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum modelo cadastrado.</p>
          )}
        </CardContent>
      </Card>
      {pode ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Novo modelo</CardTitle>
            <CardDescription>Fabricante e modelo são obrigatórios; o resto ajuda na busca e nas fichas técnicas.</CardDescription>
          </CardHeader>
          <CardContent>
            <NovoModelo />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
