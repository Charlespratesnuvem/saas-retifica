import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileDown } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { carregarAnalise } from "@/lib/analise";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dataBr, numeroOs } from "@/lib/os";
import { uuidSchema } from "@/lib/validation/schemas";
import { AcoesAnalise, DiagnosticoForm, GradeMedicoes, IniciarAnalise } from "./analise-client";

export const metadata: Metadata = { title: "Análise Dimensional e Diagnóstico" };

export default async function AnalisePage(props: PageProps<"/os/[id]/analise">) {
  const { id } = await props.params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const dados = await carregarAnalise(supabase, id);
  if (!dados) notFound();
  const { os, motor, analise, tolerancias, medicoes, modeloAnalise, tecnico } = dados;

  const tecnicoPode = ctx.papel === "owner" || ctx.papel === "admin" || ctx.papel === "tecnico";
  const editavel = tecnicoPode && analise?.status === "em_andamento" && os.status === "em_analise";
  const nomeMotor = motor.modelos_motor
    ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}`
    : (motor.descricao ?? "Motor");

  let modelos: { id: string; nome: string }[] = [];
  if (!analise) {
    const { data } = await supabase
      .from("modelos_motor")
      .select("id, fabricante, modelo")
      .eq("ativo", true)
      .order("fabricante")
      .order("modelo");
    modelos = (data ?? []).map((m) => ({ id: m.id, nome: `${m.fabricante} ${m.modelo}` }));
  }

  return (
    <div className="grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/os/${os.id}`} className="text-sm text-muted-foreground hover:underline">
            ← {numeroOs(os.numero)}
          </Link>
          <h1 className="text-2xl font-semibold">Análise Dimensional e Diagnóstico</h1>
          <p className="text-sm text-muted-foreground">
            {nomeMotor}
            {modeloAnalise ? ` · ficha ${modeloAnalise.fabricante} ${modeloAnalise.modelo}` : ""}
            {analise?.status === "concluida" ? ` · concluída em ${dataBr(analise.concluida_em, true)}` : ""}
            {tecnico ? ` · técnico: ${tecnico}` : ""}
          </p>
        </div>
        {analise ? (
          <div className="flex flex-wrap gap-2">
            {analise.status === "concluida" ? (
              <Button asChild variant="outline">
                <a href={`/os/${os.id}/analise/pdf`} target="_blank" rel="noreferrer">
                  <FileDown aria-hidden className="size-4" />
                  Baixar PDF
                </a>
              </Button>
            ) : null}
            <AcoesAnalise
              osId={os.id}
              analiseId={analise.id}
              status={analise.status as "em_andamento" | "concluida"}
              podeConcluir={editavel}
              podeReabrir={(ctx.papel === "owner" || ctx.papel === "admin") && os.status === "em_analise"}
            />
          </div>
        ) : null}
      </div>

      {!analise ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Iniciar análise</CardTitle>
            <CardDescription>
              {os.status !== "em_analise"
                ? "A análise é feita com a OS em análise (depois da recepção)."
                : "A análise usa a ficha de tolerâncias do modelo de motor."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {tecnicoPode && os.status === "em_analise" ? (
              <IniciarAnalise osId={os.id} modelos={modelos} modeloPadrao={motor.modelo_motor_id ?? ""} />
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Medições</CardTitle>
              <CardDescription>
                Digite as leituras do micrômetro ou súbito. Em diâmetros: topo X, topo Y, base X e base Y. O resultado é
                calculado ao salvar.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {tolerancias.length === 0 && medicoes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  A ficha deste modelo está vazia.{" "}
                  {analise.modelo_motor_id ? (
                    <Link href={`/configuracoes/motores/${analise.modelo_motor_id}`} className="underline">
                      Abrir ficha técnica
                    </Link>
                  ) : null}
                </p>
              ) : (
                <GradeMedicoes
                  osId={os.id}
                  analiseId={analise.id}
                  tolerancias={tolerancias}
                  medicoes={medicoes}
                  editavel={editavel}
                />
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Diagnóstico</CardTitle>
            </CardHeader>
            <CardContent>
              <DiagnosticoForm
                osId={os.id}
                analiseId={analise.id}
                editavel={editavel}
                valores={{ diagnostico: analise.diagnostico ?? "", recomendacoes: analise.recomendacoes ?? "" }}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
