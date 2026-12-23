"use client";

import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { MenuLateral } from "./menu-lateral";

/** Menu em telas pequenas, onde a barra lateral não aparece. Fecha ao navegar. */
export function MenuCelular() {
  const pathname = usePathname();
  return (
    <details key={pathname} className="relative md:hidden">
      <summary
        aria-label="Abrir menu"
        className="flex size-10 cursor-pointer list-none items-center justify-center rounded-md hover:bg-accent [&::-webkit-details-marker]:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </summary>
      <div className="absolute top-12 left-0 z-50 max-h-[80vh] w-64 overflow-y-auto rounded-md border bg-background shadow-lg">
        <MenuLateral />
      </div>
    </details>
  );
}
