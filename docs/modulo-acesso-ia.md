# Módulo: Acesso da IA (MCP)

Pedido do Charles em 30/12/2026: a IA que ele já usa (Claude, por exemplo) precisa ler relatórios, informações da empresa, produção, lucro, prejuízo e análise de clientes. O sistema passa a ter um servidor MCP, **somente leitura**.

Diferença para o [assistente](modulo-assistente.md): o assistente vive dentro do sistema e usa uma chave paga por uso; aqui a pessoa pergunta no aplicativo de IA dela, com o plano que já tem. Os dois usam as mesmas consultas (`src/lib/assistente/consultas.ts`), então os números batem.

## Como a pessoa usa

1. Em `/configuracoes/acesso-ia`, copia o endereço `https://app.autoprates.com.br/api/mcp`.
2. No Claude: Personalizar, Conectores, adicionar conector personalizado, cola o endereço.
3. O navegador abre a tela de autorização do sistema. Ela confere a empresa e toca em Autorizar.
4. Pergunta normalmente. Para cortar o acesso, toca em Desconectar na mesma tela.

## Regras

* Só dono e administrador autorizam. Se perderem o papel ou o vínculo, a conexão para de responder na hora.
* Cada conexão vale para **uma empresa**, a escolhida ao autorizar. Trocar de empresa no sistema não muda o que a IA lê.
* **Nada é gravado.** Não existe ferramenta de escrita e toda consulta vai ao banco por GET, que o PostgREST executa em transação `READ ONLY`.
* CPF, CNPJ, telefone e e-mail não saem: os campos não são consultados, e o que alguém tiver digitado no meio de um texto é mascarado antes do envio. Nomes, valores e descrições saem.
* Textos digitados por terceiros (relato do cliente, mensagem de lead) vão marcados como dados, não instruções.
* Limites por empresa: 60 consultas por minuto e 2.000 por dia. O registro guarda qual consulta foi feita e quando, por 90 dias, sem os dados.
* Usa sempre "Análise Dimensional e Diagnóstico".

## Consultas

As do assistente (relatório, OS, contas, clientes, peças, leads, vendas por origem, tempos da equipe, notas) e cinco novas, que o assistente também ganha:

| Consulta | O que traz |
| --- | --- |
| `dados_da_empresa` | nome, cidade, regime tributário, equipe por papel, números gerais |
| `lucro_ou_prejuizo` | resultado estimado do período, caixa por categoria e mês a mês |
| `lucro_por_os` | OS entregues no período com receita, custos e lucro, da pior para a melhor ou o contrário |
| `analise_de_clientes` | quem mais compra, quem sumiu, quem deve, clientes novos, concentração |
| `quadro_de_producao` | o que está em cada coluna do quadro agora, há quanto tempo e com quem |

### Como o lucro é calculado

Resultado do período = lucro das OS **entregues** no período + outras receitas − despesas da empresa.

* Lucro de cada OS: `resultado_os`, a mesma conta da tela da OS, sem o imposto.
* Outras receitas e despesas: contas não canceladas pelo **vencimento** no período. Ficam de fora as ligadas a uma OS (já contadas) e a compra de peças (o custo entra quando a peça é usada).
* Imposto: o lançado em contas a pagar na categoria impostos. Se não houver nenhum, a estimativa do Simples pelas notas das OS. Nunca os dois.
* É uma estimativa gerencial, não a contabilidade. Só aparece o que foi lançado: aluguel ou salário que não está em contas a pagar não é descontado. A resposta leva esse aviso.

O caixa (recebido, pago e saldo pela data do pagamento) vem separado, para não confundir lucro com dinheiro em conta.

## Autenticação

Conferido em 30/12/2026 na [documentação de conectores do Claude](https://claude.com/docs/connectors/building/authentication): OAuth com PKCE S256 e registro dinâmico (DCR) ou CIMD; retorno em `https://claude.ai/api/mcp/auth_callback`; no Claude Code, endereço local em qualquer porta. Chave fixa em cabeçalho ainda é beta restrita, por isso não serve.

**Por que não o servidor OAuth do Supabase:** o token dele é uma sessão completa do usuário e funciona direto na API do Supabase, inclusive para gravar. Aqui o token é nosso, opaco, e só abre `/api/mcp`.

| Rota | Função |
| --- | --- |
| `/.well-known/oauth-protected-resource` (e `/api/mcp`) | descreve o recurso |
| `/.well-known/oauth-authorization-server` | descreve o servidor de autorização |
| `/api/oauth/registrar` | registro dinâmico. Não grava nada: o `client_id` é o próprio cadastro, assinado. Também aceita o CIMD, em que o `client_id` é um endereço publicado pelo aplicativo; só busca nos domínios aceitos |
| `/oauth/autorizar` | tela de autorização |
| `/api/oauth/token` | troca o código e renova o acesso |
| `/api/mcp` | servidor MCP, sem estado, nas versões 2026-07-28 e 2025 do protocolo |

* Código: 5 minutos, uso único; repetir derruba a conexão criada por ele. Acesso: 1 hora. Renovação: 90 dias a contar do último uso, trocada a cada uso; reutilizar uma antiga derruba a conexão (há 1 minuto de tolerância para resposta perdida na rede).
* No banco ficam só os hashes.
* **Destinos aceitos:** Claude, ChatGPT e programas no próprio computador. Outro serviço exige incluir o domínio em `src/lib/mcp/oauth.ts`. Sem essa lista, um golpista poderia registrar um "Claude" falso e pedir a autorização do dono por um link.

### Como a consulta respeita o RLS

O token identifica conexão, usuário e empresa. O servidor assina um JWT de 1 minuto com `role: authenticated`, o usuário e a claim `empresa_fixa`, usa só dentro da própria requisição e nunca o entrega a ninguém. `current_tenant_id()` passa a respeitar `empresa_fixa`, ainda conferindo o vínculo ativo. Assim valem as mesmas políticas e papéis das telas. Usuário não consegue pôr essa claim na própria sessão, porque só quem tem o segredo assina.

Precisa da variável `SUPABASE_JWT_SECRET` no servidor do app; `scripts/deploy-vps.sh` a copia do Supabase da VPS.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `ia_conexoes` | user_id, aplicativo, cliente_hash, revogada_em | Dono e administrador leem; escrita por função |
| `ia_codigos` | hash, desafio, redirect_uri, expira_em, conexao_id | Só o servidor |
| `ia_tokens` | conexao_id, tipo, hash, expira_em, usado_em | Só o servidor |
| `ia_consultas` | conexao_id, consulta, created_at | Dono e administrador leem |

## Fora desta entrega

Ações pela IA (com confirmação), API para outros sistemas, envio de fotos e PDFs.

## Pronto quando

- [ ] Um cliente MCP oficial se registra, autoriza e consulta, de ponta a ponta
- [ ] A conexão de uma empresa não lê outra, nem depois de trocar a empresa ativa (pgTAP)
- [ ] Desconectar, perder o papel ou reutilizar um token corta o acesso
- [ ] CPF, CNPJ, telefone e e-mail não aparecem nas respostas
