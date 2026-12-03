import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { num } from "@/lib/validation/analise";
import { uuidSchema } from "@/lib/validation/schemas";
import { CriarFichaPadrao, LinhaTolerancia, NovaTolerancia, type Tolerancia } from "./ficha-client";

export const metadata: Metadata = { title: "Ficha técnica" };

export default async function FichaPage(props: PageProps<"/configuracoes/motores/[id]">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const pode = ctx.papel === "owner" || ctx.papel === "admin" || ctx.papel === "tecnico";
  const supabase = await createClient();

  const [{ data: modelo }, { data: tols }] = await Promise.all([
    supabase.from("modelos_motor").select("id, fabricante, modelo, cilindros").eq("id", id).maybeSingle(),
    supabase
      .from("tolerancias")
      .select(
        "id, componente, medida, tipo, unidade, posicoes, valor_nominal, minimo, maximo, max_ovalizacao, max_conicidade, ativo",
      )
      .eq("modelo_motor_id", id)
      .order("ordem"),
  ]);
  if (!modelo) notFound();

  const lista: Tolerancia[] = (tols ?? []).map((t) => ({
    id: t.id,
    ativo: t.ativo,
    valores: {
      modelo_motor_id: id,
      componente: t.componente,
      medida: t.medida,
      tipo: t.tipo as "diametro" | "simples",
      unidade: t.unidade as Tolerancia["valores"]["unidade"],
      posicoes: String(t.posicoes),
      valor_nominal: num(t.valor_nominal),
      minimo: num(t.minimo),
      maximo: num(t.maximo),
      max_ovalizacao: num(t.max_ovalizacao),
      max_conicidade: num(t.max_conicidade),
    },
  }));

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href="/configuracoes/motores" className="text-sm text-muted-foreground hover:underline">
          ← Modelos de motor
        </Link>
        <h1 className="text-2xl font-semibold">
          Ficha técnica: {modelo.fabricante} {modelo.modelo}
        </h1>
        <p className="text-sm text-muted-foreground">
          Tolerâncias usadas na Análise Dimensional e Diagnóstico. Use os valores do manual do fabricante. Mudar a ficha
          não altera análises já feitas.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Medidas</CardTitle>
          <CardDescription>
            Em medidas de diâmetro o técnico digita 4 leituras por posição (topo X, topo Y, base X, base Y) e o sistema
            calcula ovalização e conicidade. Deixe um limite em branco para não avaliá-lo.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {lista.length ? (
            <ul className="grid gap-3">
              {lista.map((t) => (
                <LinhaTolerancia key={t.id} tolerancia={t} podeEditar={pode} />
              ))}
            </ul>
          ) : (
            <div className="grid gap-3 text-sm text-muted-foreground">
              <p>Este modelo ainda não tem ficha técnica.</p>
              {pode ? <CriarFichaPadrao modeloId={id} /> : null}
            </div>
          )}
        </CardContent>
      </Card>

      {pode ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Adicionar medida</CardTitle>
          </CardHeader>
          <CardContent>
            <NovaTolerancia modeloId={id} posicoesPadrao={modelo.cilindros ?? 1} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
