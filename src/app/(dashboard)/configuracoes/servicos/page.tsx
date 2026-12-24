import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { listarGruposFiscais } from "../../estoque/pecas/grupos";
import { NovoServico, ServicoItem, type ServicoLinha } from "./servicos-client";

export const metadata: Metadata = { title: "Serviços e preços" };

function texto(v: number | string | null) {
  return v === null ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default async function ServicosPage() {
  const ctx = await requireEmpresa();
  const supabase = await createClient();
  const grupos = await listarGruposFiscais("servico");
  const { data } = await supabase
    .from("servicos")
    .select("id, codigo, descricao, unidade, preco, preco_oficina, preco_frotista, grupo_fiscal_id, ativo")
    .order("ativo", { ascending: false })
    .order("descricao");
  const podeEditar = ["owner", "admin"].includes(ctx.papel);

  const linhas: ServicoLinha[] = (data ?? []).map((s) => ({
    id: s.id,
    ativo: s.ativo,
    valores: {
      codigo: s.codigo ?? "",
      descricao: s.descricao,
      unidade: s.unidade,
      preco: texto(s.preco),
      preco_oficina: texto(s.preco_oficina),
      preco_frotista: texto(s.preco_frotista),
      grupo_fiscal_id: s.grupo_fiscal_id ?? "",
    },
  }));

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Serviços e tabela de preços</h1>
        <p className="text-sm text-muted-foreground">
          Ao incluir um serviço no orçamento, o preço sugerido segue o perfil do cliente. O atendente pode ajustar na hora.
        </p>
      </div>
      {podeEditar ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Novo serviço</CardTitle>
            <CardDescription>O grupo fiscal define o código de serviço que sai na NFS-e. As peças ficam em Estoque.</CardDescription>
          </CardHeader>
          <CardContent>
            <NovoServico grupos={grupos} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent className="overflow-x-auto pt-6">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">Serviço</th>
                <th className="py-1 font-medium">Unid.</th>
                <th className="py-1 text-right font-medium">Cliente final</th>
                <th className="py-1 text-right font-medium">Oficina parceira</th>
                <th className="py-1 text-right font-medium">Frotista</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((s) => (
                <ServicoItem key={s.id} servico={s} grupos={grupos} podeEditar={podeEditar} />
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
