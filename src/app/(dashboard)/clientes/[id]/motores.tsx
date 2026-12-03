import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MotorItem, NovoMotor, type Modelo, type MotorLinha } from "./motores-client";

export async function Motores({ clienteId, podeEditar }: { clienteId: string; podeEditar: boolean }) {
  const supabase = await createClient();
  const [{ data: motores }, { data: modelos }] = await Promise.all([
    supabase
      .from("motores")
      .select(
        "id, modelo_motor_id, descricao, numero_motor, numero_serie, aplicacao, placa, km_atual, observacoes, ativo, modelos_motor(fabricante, modelo)",
      )
      .eq("cliente_id", clienteId)
      .order("created_at", { ascending: false }),
    supabase.from("modelos_motor").select("id, fabricante, modelo, ativo").order("fabricante").order("modelo"),
  ]);

  const lista: MotorLinha[] = (motores ?? []).map((m) => {
    const modelo = m.modelos_motor as unknown as { fabricante: string; modelo: string } | null;
    return {
      id: m.id,
      titulo: modelo ? `${modelo.fabricante} ${modelo.modelo}` : (m.descricao ?? "Motor"),
      valores: {
        cliente_id: clienteId,
        modelo_motor_id: m.modelo_motor_id ?? "",
        descricao: m.descricao ?? "",
        numero_motor: m.numero_motor ?? "",
        numero_serie: m.numero_serie ?? "",
        aplicacao: m.aplicacao ?? "",
        placa: m.placa ?? "",
        km_atual: m.km_atual === null ? "" : String(m.km_atual),
        observacoes: m.observacoes ?? "",
      },
    };
  });
    // Modelos desativados continuam na lista só para os motores que já os usam.
  const emUso = new Set(lista.map((m) => m.valores.modelo_motor_id));
  const listaModelos: Modelo[] = (modelos ?? [])
    .filter((m) => m.ativo || emUso.has(m.id))
    .map((m) => ({ id: m.id, nome: `${m.fabricante} ${m.modelo}${m.ativo ? "" : " (inativo)"}` }));

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Motores do cliente</CardTitle>
        </CardHeader>
        <CardContent>
          {lista.length ? (
            <ul className="divide-y">
              {lista.map((m) => (
                <MotorItem key={m.id} motor={m} modelos={listaModelos} podeEditar={podeEditar} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum motor cadastrado para este cliente.</p>
          )}
        </CardContent>
      </Card>
      {podeEditar ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cadastrar motor</CardTitle>
          </CardHeader>
          <CardContent>
            <NovoMotor clienteId={clienteId} modelos={listaModelos} />
            <p className="mt-4 text-xs text-muted-foreground">
              Não achou o modelo? Cadastre em{" "}
              <Link href="/configuracoes/motores" className="underline">
                Modelos de motor
              </Link>{" "}
              ou descreva o motor no campo Descrição.
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
