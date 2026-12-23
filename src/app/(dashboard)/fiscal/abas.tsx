import Link from "next/link";
import { cn } from "@/lib/utils";

const ABAS = [
  { href: "/fiscal", label: "Notas emitidas" },
  { href: "/fiscal/recebidas", label: "Notas recebidas" },
  { href: "/fiscal/cadastros", label: "Dados fiscais de peças e serviços" },
] as const;

export function AbasFiscal({ atual }: { atual: (typeof ABAS)[number]["href"] }) {
  return (
    <nav aria-label="Seções do fiscal" className="flex gap-1 overflow-x-auto border-b">
      {ABAS.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          aria-current={atual === a.href ? "page" : undefined}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground",
            atual === a.href && "border-primary font-medium text-foreground",
          )}
        >
          {a.label}
        </Link>
      ))}
    </nav>
  );
}
