"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, Boxes, Building2, ChartColumn, ClipboardList, Cog, Columns3, Contact, CreditCard, Factory, Landmark, LayoutDashboard, Megaphone, Plug, ReceiptText, Smartphone, Sparkles, Tags, TrendingUp, Users, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

const ITENS = [
  { href: "/painel", label: "Painel", icon: LayoutDashboard },
  { href: "/assistente", label: "Assistente", icon: Sparkles },
  { href: "/relatorios", label: "Relatórios", icon: ChartColumn },
  { href: "/vendas", label: "Vendas", icon: TrendingUp },
  { href: "/os", label: "Ordens de Serviço", icon: ClipboardList },
  { href: "/producao", label: "Quadro de produção", icon: Factory },
  { href: "/operador", label: "App do operador", icon: Smartphone },
  { href: "/estoque", label: "Estoque", icon: Boxes },
  { href: "/financeiro", label: "Financeiro", icon: Wallet },
  { href: "/fiscal", label: "Fiscal", icon: ReceiptText },
  { href: "/clientes", label: "Clientes", icon: Contact },
  { href: "/configuracoes/motores", label: "Modelos de motor", icon: Cog },
  { href: "/configuracoes/servicos", label: "Serviços e preços", icon: Tags },
  { href: "/configuracoes/quadro", label: "Configurar quadro", icon: Columns3 },
  { href: "/configuracoes/vendas", label: "Captação de leads", icon: Megaphone },
  { href: "/configuracoes/cobranca", label: "Cobrança online", icon: CreditCard },
  { href: "/configuracoes/fiscal", label: "Configuração fiscal", icon: Landmark },
  { href: "/configuracoes/assistente", label: "Configurar assistente", icon: Bot },
  { href: "/configuracoes/acesso-ia", label: "Acesso da IA", icon: Plug },
  { href: "/configuracoes/empresa", label: "Empresa", icon: Building2 },
  { href: "/configuracoes/usuarios", label: "Usuários", icon: Users },
] as const;

export function MenuLateral() {
  const pathname = usePathname();
  return (
    <nav aria-label="Menu principal" className="grid gap-1 p-2">
      {ITENS.map(({ href, label, icon: Icon }) => {
        const ativo = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={ativo ? "page" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent",
              ativo && "bg-accent font-medium",
            )}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
