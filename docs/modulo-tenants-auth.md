# Módulo: empresas, login e usuários (Fase 0)

O cadastro cria a conta; o onboarding cria a empresa, o vínculo de dono e ativa a empresa para o usuário, numa única função do banco.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `tenants` | nome_fantasia, razao_social, cnpj, slug, telefone, email, endereço completo, codigo_ibge, logo_path, plano, status, trial_ate | Raiz do isolamento. Leitura: empresas com vínculo ativo. Edição: owner/admin, só colunas cadastrais |
| `profiles` | id (= auth.users.id), nome, telefone, avatar_path, active_tenant_id | Criado por trigger no cadastro. `active_tenant_id` só muda por `trocar_empresa` |
| `memberships` | tenant_id, user_id, role, ativo | `unique (tenant_id, user_id)`. Sem escrita direta |
| `convites` | tenant_id, email, role, token, expira_em, aceito_em | Expira em 7 dias. Um pendente por e-mail |
| `tenant_counters` | tenant_id, chave, valor | Numeração por empresa via `next_number(chave)` |
| `audit_log` | tenant_id, user_id, tabela, registro_id, acao, antes, depois | Trigger em tenants, memberships e convites |

## Funções (RPC)

| Função | Quem pode | O que faz |
| --- | --- | --- |
| `current_tenant_id()` | todos | Empresa ativa, só se o vínculo estiver ativo e a empresa não cancelada |
| `has_role(text[])` | todos | Papel do usuário na empresa ativa |
| `criar_empresa(...)` | logado | Cria empresa + vínculo owner + ativa |
| `trocar_empresa(uuid)` | logado com vínculo | Troca a empresa ativa |
| `criar_convite(email, role)` | owner, admin | Gera token de 64 hex; admin não convida owner |
| `obter_convite(token)` | anônimo | Nome da empresa, e-mail, papel e situação do convite |
| `aceitar_convite(token)` | logado com o e-mail convidado | Cria ou reativa o vínculo e ativa a empresa |
| `alterar_papel(id, role)` | owner, admin | Só owner mexe em owner; a empresa nunca fica sem dono ativo |
| `definir_membro_ativo(id, bool)` | owner, admin | Mesmas regras de dono |
| `listar_membros()` | owner, admin | Membros com e-mail (auth.users não é exposto) |
| `next_number(chave)` | logado com empresa | Próximo número da sequência da empresa |

## Papéis

| Papel | Pode |
| --- | --- |
| owner | Tudo, inclusive plano e transferência de dono |
| admin | Operação e usuários, exceto mexer em dono |
| atendente | Clientes, leads, OS, orçamentos, checklist de entrada |
| tecnico | OS, etapas, tempos, fotos e Análise Dimensional e Diagnóstico |
| financeiro | Financeiro e faturamento (Fases 4 e 5) |
| contador | Somente leitura de notas e exportação de XML (Fase 5) |

## Telas e rotas

* `src/app/(auth)/login`, `cadastro`, `recuperar-senha`, `redefinir-senha`, `convite/[token]`
* `src/app/auth/confirmar` — destino dos links de e-mail do Supabase
* `src/app/onboarding` — dados da empresa no primeiro acesso
* `src/app/selecionar-empresa` — quando há vínculos mas nenhuma empresa ativa
* `src/app/(dashboard)/painel`, `configuracoes/empresa`, `configuracoes/usuarios`
* `src/proxy.ts` — renova a sessão e faz a checagem otimista de login

## Pronto quando

- [x] Cadastro, login, recuperação de senha e convite de ponta a ponta
- [x] Usuário com dois vínculos troca de empresa e só vê os dados da ativa
- [x] Teste de isolamento entre dois tenants passando (`supabase/tests/database`)
- [x] Técnico não consegue gerenciar usuários nem pela tela nem chamando a função
