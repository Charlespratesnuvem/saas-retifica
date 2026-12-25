import { Suspense } from "react";
import Link from "next/link";
import { Wrench } from "lucide-react";
import { BarraSuperior } from "./barra-superior";
import { MenuCelular } from "./menu-celular";
import { MenuLateral } from "./menu-lateral";

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-1">
      <aside className="hidden w-60 shrink-0 border-r bg-muted/30 md:block print:hidden">
        <Link href="/painel" className="flex h-14 items-center gap-2 border-b px-4 font-semibold">
          <Wrench aria-hidden className="size-5" />
          Gestão de Retífica
        </Link>
        <MenuLateral />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 print:hidden items-center justify-between gap-2 border-b px-4 md:gap-4">
          <Suspense>
            <MenuCelular />
          </Suspense>
          <Suspense fallback={<span className="text-sm text-muted-foreground">Carregando…</span>}>
            <BarraSuperior />
          </Suspense>
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
