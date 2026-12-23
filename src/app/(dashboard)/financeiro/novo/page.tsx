import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PAPEIS_RECEBER, podeMexer } from "@/lib/financeiro";
import { hojeSp } from "@/lib/vendas";
import { LancamentoForm } from "./lancamento-form";

export const metadata: Metadata = { title: "Nova conta" };

export default async function NovaContaPage(props: PageProps<"/financeiro/novo">) {
  const ctx = await requireEmpresa(PAPEIS_RECEBER);
  const tipo = (await props.searchParams).tipo === "pagar" ? "pagar" : "receber";
  if (!podeMexer(ctx.papel, tipo)) redirect("/financeiro/novo?tipo=receber");
  const supabase = await createClient();
  const { data } =
    tipo === "receber"
      ? await supabase.from("clientes").select("id, nome").eq("ativo", true).order("nome").limit(3000)
      : await supabase.from("fornecedores").select("id, nome").eq("ativo", true).order("nome").limit(3000);
  return (
    <div className="grid max-w-2xl gap-6">
      <div>
        <Link href={tipo === "pagar" ? "/financeiro?tipo=pagar" : "/financeiro"} className="text-sm text-muted-foreground hover:underline">
          ← Financeiro
        </Link>
        <h1 className="text-2xl font-semibold">{tipo === "receber" ? "Nova conta a receber" : "Nova conta a pagar"}</h1>
      </div>
      <LancamentoForm tipo={tipo} pessoas={data ?? []} hoje={hojeSp()} />
    </div>
  );
}
