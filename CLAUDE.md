# CLAUDE.md — SaaS de Gestão Completa para Retífica de Motores

@AGENTS.md

## 1. Visão Geral do Projeto
Este é um SaaS multi-tenant desenvolvido para gerenciar 100% da operação de retíficas de motores, cobrindo toda a jornada do cliente: da captação de leads e marketing até o controle técnico de usinagem, faturamento fiscal híbrido, conciliação financeira e pós-venda com gestão de garantia.

---

## 2. Stack Tecnológica Obrigatória
* **Framework Full-stack:** Next.js (App Router) + TypeScript (strict mode).
* **Estilização e UI:** Tailwind CSS + shadcn/ui + Lucide Icons.
* **Banco de Dados, Auth e Storage:** Supabase (PostgreSQL + Row Level Security).
* **Validação e Formulários:** Zod + React Hook Form.
* **Orquestração de Automações Externas:** n8n (via Webhooks e API Routes).
* **Hospedagem:** Vercel ou Docker em VPS.

---

## 3. Regras de Negócio e Terminologia (Invioláveis)
1. **Terminologia Técnica:** Utilize sempre **"Análise Dimensional e Diagnóstico"** para avaliações técnicas de motores e componentes. **Nunca** utilize a palavra "laudo" na interface, banco de dados ou PDFs.
2. **Isolamento Multi-tenant:** Toda tabela de negócio DEVE possuir a coluna `tenant_id` (referenciando `tenants.id`).
3. **Segurança (RLS):** Toda tabela no Supabase deve ter Row Level Security (RLS) ativado. Nenhuma query no backend pode omitir o filtro pelo `tenant_id` do usuário autenticado.
4. **Origem das Peças:** O sistema deve sempre distinguir **peças fornecidas pela retífica** (baixam estoque, compõem margem e entram na NF-e de venda) de **peças fornecidas pelo cliente** (apenas conferência na OS, sem faturamento).

---

## 4. Jornada Completa do Sistema (Módulos)

### Módulo 1: Marketing, Redes Sociais e Captação de Leads
* **Captação:** Formulários embutíveis e webhooks para receber leads de landing pages, anúncios (Meta/Google Ads) e WhatsApp.
* **Rastreamento:** Armazenar obrigatoriamente `utm_source`, `utm_medium`, `utm_campaign` e canal de origem.
* **Redes Sociais:** Integração via API (Meta Graph API ou agregador) para agendamento de publicações e leitura de métricas de engajamento.
* **Indicadores:** Custo por lead, taxa de conversão (Lead → Orçamento → OS Aprovada).

### Módulo 2: CRM, Entrada de Clientes e Vendas
* **Perfis de Cliente:** Classificação entre Cliente Final (PF), Oficina Mecânica Parceira (com tabela de preço diferenciada) e Frotista/Indústria (PJ).
* **Funil Comercial (Kanban):** `Novo Lead` → `Motor Recebido` → `Em Orçamento` → `Aguardando Aprovação` → `Aprovado` / `Perdido` (com motivo de perda).
* **Orçamento Digital:** Link público exclusivo (sem necessidade de login) com detalhamento de serviços, peças e prazos. O botão "Aprovar Orçamento" registra data, hora e IP do cliente.

### Módulo 3: Recebimento, Análise Técnica e Ordens de Serviço (OS)
* **Checklist de Entrada:** Registro fotográfico obrigatório na recepção (com compressão de imagem no navegador antes do upload no Supabase Storage) e conferência de peças/acessórios recebidos.
* **Análise Dimensional e Diagnóstico:** Ficha técnica estruturada por modelo de motor comparando medições reais (ovalização, conicidade, folgas de mancais/bielas, empenamento, altura de cabeçote) com as tolerâncias de fábrica.
* **Kanban de Chão de Fábrica:** `Desmontagem` → `Lavagem Química` → `Análise Dimensional` → `Usinagem` → `Montagem` → `Controle de Qualidade` → `Pronto / Expedição`.
* **Rastreabilidade:** Registrar operador responsável e tempo gasto em cada etapa.
* **Portal do Cliente:** Link público de acompanhamento em tempo real com status atual e fotos selecionadas do processo.

### Módulo 4: Peças e Estoque
* **Cadastro:** Código interno, fabricante, aplicação (motores compatíveis), estoque mínimo, custo médio e dados fiscais (NCM, CEST, Origem, CFOP, CSOSN/CST).
* **Entradas:** Importação de XML de NF-e de compra para entrada automática no estoque, atualização de custo e geração de Conta a Pagar.
* **Saídas:** Reserva de peças na aprovação da OS e baixa automática na finalização.

### Módulo 5: Financeiro, Bancos e Conciliação
* **Contas a Pagar e Receber:** Lançamento automático de receitas ao aprovar OS; controle de parcelas, juros, inadimplência e centros de custo.
* **Pagamentos (Asaas):** Geração de Pix, boleto e link de cartão direto pela OS. Rota `/api/webhooks/asaas` para baixa automática no financeiro ao confirmar pagamento.
* **Rede de Cartões:** Cadastro de taxas por bandeira e número de parcelas para cálculo automático do valor líquido e conciliação de repasses.
* **Conciliação Bancária:** Parser nativo em TypeScript para importação de arquivos **OFX** (e suporte futuro a Open Finance) cruzando extrato bancário com lançamentos internos.
* **Gerencial:** Fluxo de caixa diário/mensal, DRE simplificado e lucratividade real por OS.

### Módulo 6: Módulo Fiscal (Operação Híbrida)
* **Regra de Arquitetura:** Nunca comunicar diretamente com SEFAZ ou Prefeituras. Integrar via API Fiscal (Nuvem Fiscal, Focus NFe ou PlugNotas).
* **Configuração por Tenant:** Upload criptografado de Certificado Digital A1 (com alerta de vencimento 30 dias antes), regime tributário, IE, IM, CNAE, séries e chave `Homologação / Produção`.
* **Grupos Tributários:** Perfis reutilizáveis de tributação para vincular em massa a peças e serviços.
* **Faturamento Desmembrado da OS:** Ao faturar uma OS, separar automaticamente:
  * Serviços de usinagem/mão de obra → **NFS-e** (Prefeitura).
  * Peças fornecidas pela retífica → **NF-e** (SEFAZ).
* **Outros Documentos:** Suporte a **NF-e de Remessa/Retorno para Conserto** (motores de PJ) e importação de **NF-e de Entrada**.
* **Eventos e Pós-Emissão:** Controle assíncrono via `/api/webhooks/fiscal` (`Rascunho` → `Processando` → `Autorizada` / `Rejeitada`), Cancelamento, Carta de Correção (CC-e) e Inutilização.
* **Área do Contador:** Perfil somente leitura com exportação em lote (`.zip`) de todos os XMLs do mês separados por status.

### Módulo 7: Pós-Venda, Garantia e Retenção
* **Termo de Garantia:** Geração automática na entrega do motor definindo prazo (meses) e limite de quilometragem, vinculando os dados da Análise Dimensional e Diagnóstico.
* **Régua de Relacionamento (WhatsApp):** Disparos automáticos programados após a entrega da OS:
  * **7 dias:** Verificação inicial de funcionamento e vazamentos.
  * **30 dias / 1.000 km:** Lembrete de revisão, troca de óleo e reapertos (conforme especificação do motor).
  * **Pesquisa NPS:** Link rápido de avaliação (0 a 10) salvo no histórico do cliente.
* **Gestão de Garantia / Retrabalho:** Fluxo para abrir uma "OS de Garantia" vinculada à OS original (valor de venda zerado, mas contabilizando custo real de peças e horas de bancada para indicador de índice de retrabalho).

---

## 5. Mapa de Integrações (API Routes)
* `/api/webhooks/asaas` — Confirmação de pagamentos e assinaturas do SaaS.
* `/api/webhooks/fiscal` — Retorno assíncrono de NF-e/NFS-e (salva XML/PDF e dispara envio ao cliente).
* `/api/webhooks/whatsapp` — Recebimento de mensagens/leads via API Oficial da Meta ou Evolution API (n8n).
* `/api/webhooks/leads` — Entrada de leads de formulários externos e anúncios.
* **E-mails Transacionais:** Usar Resend ou Postmark para envio de acessos, orçamentos, notas fiscais e alertas.

---

## 6. Padrões de Desenvolvimento para o Claude Code
1. **Planeje antes de codar:** Antes de implementar qualquer módulo novo, crie um arquivo de especificação curta em `/docs/modulo-nome.md` descrevendo tabelas, rotas e telas. Só inicie o código após validação.
2. **Estrutura de Pastas:**
   * `src/app/(auth)/` — Login, cadastro e recuperação de senha.
   * `src/app/(dashboard)/` — Aplicação principal protegida.
   * `src/app/p/` — Páginas públicas (Aprovação de Orçamento, Portal do Cliente, Pesquisa NPS).
   * `src/app/api/webhooks/` — Webhooks externos validados por assinatura/token.
   * `src/lib/` — Clientes Supabase, Asaas, API Fiscal, parser OFX e utilitários.
   * `src/components/ui/` — Componentes base shadcn/ui.
3. **Qualidade de Código:**
   * Use Server Components por padrão; use `"use client"` apenas em componentes interativos.
   * Valide todo payload de entrada (Server Actions e API Routes) com **Zod**.
   * Nunca exponha chaves de API ou `SUPABASE_SERVICE_ROLE_KEY` no client-side.
   * Trate erros de forma explícita e exiba feedback claro (toasts) em português do Brasil.
4. **Controle de Versão:** Trabalhe em entregas incrementais (uma funcionalidade completa por vez) mantendo o build (`npm run build`) e o TypeScript (`tsc --noEmit`) sempre sem erros.

---

## 7. Decisões do projeto (registradas em 03/12/2026)
* **Hospedagem:** tudo na VPS Hostinger em Docker, atrás do Caddy: app Next.js, Supabase self-hosted, n8n e Evolution API. Serviços externos só onde não há alternativa: API fiscal, Asaas, Resend e backup externo (Cloudflare R2 ou Backblaze B2).
* **Domínio:** `app.autoprates.com.br` (sistema) e `supabase.autoprates.com.br` (API do Supabase).
* **Tenant ativo:** `profiles.active_tenant_id`, validado contra `memberships` pela função `public.current_tenant_id()`. Nas políticas, chame sempre `(select public.current_tenant_id())`. Não depende de claims customizadas no JWT, então trocar de empresa vale na hora.
* **Escrita sensível via funções SQL:** `memberships`, `convites` e `tenants` (criação) só mudam por funções `security definer` que validam papel e regras. Não conceda INSERT/UPDATE direto nessas tabelas.
* **Next.js 16:** `cacheComponents` desligado (o cliente do Supabase lê o relógio ao iniciar, o que o prerender parcial rejeita). O middleware agora se chama `src/proxy.ts`. Leia `node_modules/next/dist/docs/` antes de usar APIs novas.
* **Testes de banco:** `npx supabase test db` (com Docker) ou `scripts/test-db-local.sh` (Postgres comum + pgTAP). Toda tabela nova ganha teste de isolamento entre tenants.
* **Fiscal (23/12/2026):** provedor Focus NFe, por adaptador em `src/lib/fiscal`. O contador corrige os dados fiscais (exceção à regra de somente leitura), e rotina automática nunca sobrescreve valor digitado por ele. A conferência periódica das notas roda em `src/instrumentation.ts`. Certificado A1 e senha não ficam guardados no sistema.
* **Faturamento (24/12/2026):** com a emissão automática ligada em Configuração fiscal (nasce desligada), a nota sai sozinha quando a OS pronta é toda paga, ou na entrega. O botão Faturar OS faz parcelas, cobranças e notas num comando. A fila é a tabela `faturamentos`, gravada por gatilho e processada em `src/lib/fiscal/faturamento.ts`. Ver `docs/modulo-faturamento.md`.
* **Quadro de produção (25/12/2026):** a coluna do quadro é calculada em `src/lib/quadro.ts`, nunca gravada. Desmontagem e montagem são opcionais e nascem desligadas. Serviço já autorizado entra por `abrir_os` direto na usinagem; o resto passa por análise e autorização. Sem autorização, cobra lavação e análise. A OS só sai do quadro entregue e faturada. Ver `docs/modulo-quadro-producao.md`.
* **App dos operadores (25/12/2026):** página instalável em `/operador`, que guarda os lançamentos no aparelho (IndexedDB) e envia pelas rotas `/api/operador/*`. O formato dessas rotas precisa continuar aceitando versões antigas do app. Lançamento que não cabe mais na OS vira "conferir", nunca é aplicado por cima nem apagado. Ver `docs/modulo-app-operador.md`.
* **Acesso da IA (30/12/2026):** servidor MCP em `/api/mcp`, somente leitura, com OAuth próprio (não o do Supabase, cujo token também grava). Consulta nova entra em `src/lib/assistente/consultas.ts`, sempre por GET, e vale para o assistente e para o MCP. A conexão é presa a uma empresa pela claim `empresa_fixa`. CPF, CNPJ, telefone e e-mail não saem. Ver `docs/modulo-acesso-ia.md`.
* **Especificações:** ficam em `docs/`. O plano geral está em `docs/plano-geral.md`.
