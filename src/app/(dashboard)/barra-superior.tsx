import { LogOut } from "lucide-react";
import { requireEmpresa } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { PAPEL_LABEL } from "@/lib/validation/schemas";
import { sair } from "@/app/(auth)/actions";
import { SeletorEmpresa } from "./seletor-empresa";

export async function BarraSuperior() {
  const ctx = await requireEmpresa();
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        {ctx.empresas.length > 1 ? (
          <SeletorEmpresa atual={ctx.empresa.id} empresas={ctx.empresas.map(({ id, nome_fantasia }) => ({ id, nome_fantasia }))} />
        ) : (
          <span className="truncate font-medium">{ctx.empresa.nome_fantasia}</span>
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="hidden text-right text-sm sm:block">
          <span className="block font-medium leading-tight">{ctx.nome || ctx.email}</span>
          <span className="block text-xs text-muted-foreground">{PAPEL_LABEL[ctx.papel]}</span>
        </span>
        <form action={sair}>
          <Button type="submit" variant="ghost" size="icon" aria-label="Sair">
            <LogOut />
          </Button>
        </form>
      </div>
    </>
  );
}
