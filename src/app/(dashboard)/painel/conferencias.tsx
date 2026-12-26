import Link from "next/link";
import { requireEmpresa } from "@/lib/auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { podeVerFinanceiro } from "@/lib/financeiro";
import { podeVerFiscal } from "@/lib/notas";
import { numeroOs } from "@/lib/os";
import { createClient } from "@/lib/supabase/server";
import { hojeSp } from "@/lib/vendas";

/** O que o sistema não consegue resolver sozinho. Sem pendência, não aparece. */
export async function Conferencias() {
  const { papel } = await requireEmpresa();
  if (!podeVerFiscal(papel) && !podeVerFinanceiro(papel)) return null;
  const supabase = await createClient();
  const [{ data: fila }, { count: rejeitadas }, { count: vencidas }, { count: extrato }] = await Promise.all([
    supabase
      .from("faturamentos")
      .select("os_id, mensagem, ordens_servico(numero)")
      .eq("status", "conferir")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("notas_fiscais").select("id", { count: "exact", head: true }).eq("status", "rejeitada"),
    supabase
      .from("lancamentos")
      .select("id", { count: "exact", head: true })
      .eq("tipo", "receber")
      .eq("status", "aberto")
      .lt("vencimento", hojeSp()),
    // O RLS só mostra o extrato a quem vê o financeiro inteiro.
    supabase.from("extrato_linhas").select("id", { count: "exact", head: true }).eq("situacao", "pendente"),
  ]);
  if (!fila?.length && !rejeitadas && !vencidas && !extrato) return null;
  return (
    <Card data-testid="conferencias">
      <CardHeader>
        <CardTitle className="text-base">Precisa da sua conferência</CardTitle>
        <CardDescription>O restante segue sozinho.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 text-sm">
          {(fila ?? []).map((f) => (
            <li key={f.os_id}>
              <Link href={`/os/${f.os_id}`} className="font-medium underline">
                {numeroOs((f.ordens_servico as unknown as { numero: number }).numero)}
              </Link>
              <span className="text-muted-foreground">: nota parada. {f.mensagem}</span>
            </li>
          ))}
          {rejeitadas ? (
            <li>
              <Link href="/fiscal?situacao=rejeitada" className="underline">
                {rejeitadas === 1 ? "1 nota rejeitada" : `${rejeitadas} notas rejeitadas`}
              </Link>
            </li>
          ) : null}
          {extrato ? (
            <li>
              <Link href="/financeiro/conciliacao" className="underline">
                {extrato === 1 ? "1 movimento do banco sem par" : `${extrato} movimentos do banco sem par`}
              </Link>
            </li>
          ) : null}
          {vencidas ? (
            <li>
              <Link href="/financeiro" className="underline">
                {vencidas === 1 ? "1 conta a receber vencida" : `${vencidas} contas a receber vencidas`}
              </Link>
            </li>
          ) : null}
        </ul>
      </CardContent>
    </Card>
  );
}
