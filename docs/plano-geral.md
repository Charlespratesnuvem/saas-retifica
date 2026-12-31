# Plano geral

Versão completa e comentada: documento "SaaS Retífica: plano geral e especificações do núcleo" (Claude Docs, 03/12/2026). Este arquivo é o resumo que acompanha o código.

## Ordem de entrega

| Fase | Entrega | Pronto quando |
| --- | --- | --- |
| 0. Fundação | Repositório, Next.js, Supabase self-hosted com backup externo, login, empresas, usuários, papéis, RLS base, auditoria, CI | Dois tenants de teste não enxergam os dados um do outro (teste automatizado) |
| 1. Núcleo operacional | Clientes, motores, OS, checklist com fotos, Análise Dimensional e Diagnóstico, Kanban de chão de fábrica, portal do cliente | Uma OS vai da recepção à expedição com fotos, medições, tempos por etapa e PDF da análise |
| 2. Vendas | Itens e orçamento na OS, link público de aprovação (data, hora, IP), funil Kanban, motivo de perda, tabela de preço por perfil, leads com UTM | Lead vira orçamento aprovado pelo link sem login |
| 3. Estoque | Cadastro com dados fiscais, entrada por XML de NF-e, custo médio, reserva e baixa | Peça da retífica baixa o estoque; peça do cliente não |
| 4. Financeiro | Contas a pagar e receber ligadas às OS e às notas de compra, cobrança online com baixa automática (Asaas, preparado para outros). Depois: OFX, taxas de cartão, DRE, lucro por OS, assinatura do SaaS | Pagamento confirmado no Asaas dá baixa sozinho |
| 5. Fiscal | Configuração fiscal, certificado A1, grupos tributários, NFS-e e NF-e desmembradas, remessa e retorno, eventos, área do contador | Uma OS gera NFS-e e NF-e autorizadas em homologação |
| 6. Pós-venda | Termo de garantia, régua de WhatsApp, NPS, OS de garantia, índice de retrabalho | A entrega agenda os disparos e o NPS volta ao histórico |
| 7. Marketing | Redes sociais, custo por lead, conversão por campanha | Painel mostra o funil por campanha |

## Infraestrutura

* VPS Hostinger KVM 2 (2 vCPU, 8 GB, 100 GB) nas Fases 0 e 1, com o Supabase sem os serviços opcionais de logs e analytics e o NocoDB desligado. Subir para KVM 4 antes da primeira retífica pagante.
* Produção na VPS; desenvolvimento com Supabase local.
* Backup diário do banco e do Storage para armazenamento externo, guardando 30 dias (`infra/backup/`).
* Deploy por GitHub Actions via SSH, disparado manualmente (`.github/workflows/deploy.yml`).

## Especificações por módulo

* [Empresas, login e usuários](modulo-tenants-auth.md) — implementado na Fase 0
* [Clientes e motores](modulo-clientes.md) — implementado na Fase 1a
* [Ordem de Serviço](modulo-os.md) — Fase 1 completa (1b, 1c e 1d)
* [Vendas e CRM](modulo-vendas.md) — Fase 2
* [Peças e Estoque](modulo-estoque.md) — Fase 3 (marketplaces: estrutura pronta, conexão na Fase 3b)
* [Financeiro](modulo-financeiro.md) — Fase 4 (contas a receber e a pagar, cobrança online pelo Asaas)
* [Fiscal](modulo-fiscal.md) — Fase 5 (NFS-e e NF-e pela Focus NFe, notas recebidas, área do contador)
* [Assistente e Relatórios](modulo-assistente.md) — relatórios, resumo diário por e-mail e agente que propõe ações
* [Acesso da IA](modulo-acesso-ia.md) — servidor MCP só de leitura, para perguntar sobre a empresa no Claude ou no ChatGPT
