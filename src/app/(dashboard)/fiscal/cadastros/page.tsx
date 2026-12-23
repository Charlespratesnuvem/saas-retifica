import type { Metadata } from "next";
import { requireEmpresa } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PAPEIS_CORRIGIR, podeConfigurarFiscal } from "@/lib/notas";
import { listarGruposFiscais } from "../../estoque/pecas/grupos";
import { AbasFiscal } from "../abas";
import { PecaFiscalForm, ServicoFiscalForm } from "./cadastros-client";

export const metadata: Metadata = { title: "Dados fiscais de peças e serviços" };

const LIMITE = 50;
const um = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function CadastrosFiscaisPage(props: PageProps<"/fiscal/cadastros">) {
  const ctx = await requireEmpresa(PAPEIS_CORRIGIR);
  const sp = await props.searchParams;
  const q = um(sp.q).replace(/[,()*%\\:"]/g, " ").trim().slice(0, 80);
  const todas = um(sp.ver) === "todas" || q !== "";
  const supabase = await createClient();

  let consulta = supabase
    .from("pecas")
    .select("id, codigo, descricao, ncm, cest, origem, cfop, csosn_cst, grupo_fiscal_id, ncm_valido", { count: "exact" })
    .eq("ativo", true)
    .order("descricao")
    .limit(LIMITE);
  if (q) consulta = consulta.or(`descricao.ilike.*${q}*,codigo.ilike.*${q}*,ncm.like.${q.replace(/\D/g, "") || "x"}*`);
  else if (!todas) consulta = consulta.or("ncm.is.null,origem.is.null,ncm_valido.is.false");

  const [{ data: pecas, count, error }, gruposPeca, gruposServico, { data: servicos }] = await Promise.all([
    consulta,
    listarGruposFiscais("peca"),
    listarGruposFiscais("servico"),
    supabase.from("servicos").select("id, descricao, grupo_fiscal_id").eq("ativo", true).order("descricao"),
  ]);

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold">Fiscal</h1>
      <AbasFiscal atual="/fiscal/cadastros" />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Peças</CardTitle>
          <CardDescription>
            Os NCM são conferidos sozinhos na tabela oficial. O sistema só avisa; quem corrige é você ou o contador.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <form className="flex flex-wrap items-center gap-3" role="search">
            <Input name="q" defaultValue={q} placeholder="Descrição, código ou NCM" aria-label="Buscar peças" className="sm:w-72" />
            <NativeSelect name="ver" defaultValue={todas ? "todas" : ""} aria-label="Mostrar" className="w-48">
              <option value="">Só com pendência</option>
              <option value="todas">Todas</option>
            </NativeSelect>
            <Button type="submit" variant="secondary">
              Filtrar
            </Button>
          </form>
          {error ? (
            <p className="text-sm text-destructive">Não foi possível carregar as peças.</p>
          ) : !pecas?.length ? (
            <p className="text-sm text-muted-foreground">{todas ? "Nenhuma peça encontrada." : "Nenhuma peça com dado fiscal pendente."}</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {pecas.map((p) => (
                <li key={p.id} className="px-3 py-2">
                  <details>
                    <summary className="cursor-pointer text-sm">
                      <span className="font-medium">{p.descricao}</span>{" "}
                      <span className="text-muted-foreground">
                        {p.codigo} · NCM {p.ncm ?? "faltando"}
                      </span>{" "}
                      {p.ncm_valido === false ? <Badge variant="destructive">NCM não existe na tabela oficial</Badge> : null}
                      {p.origem === null ? <Badge variant="outline">Sem origem</Badge> : null}
                    </summary>
                    <PecaFiscalForm peca={p} grupos={gruposPeca} />
                  </details>
                </li>
              ))}
            </ul>
          )}
          {(count ?? 0) > LIMITE ? (
            <p className="text-xs text-muted-foreground">
              Mostrando {LIMITE} de {count}. Use a busca para achar as outras.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Serviços</CardTitle>
          <CardDescription>O grupo define o código de serviço que sai na NFS-e.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {servicos?.length ? (
            servicos.map((s) => (
              <ServicoFiscalForm key={s.id} servico={s} grupos={gruposServico} podeEditar={podeConfigurarFiscal(ctx.papel)} />
            ))
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum serviço cadastrado.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
