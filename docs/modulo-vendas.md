# Módulo: Vendas e CRM (Fase 2)

Leva o contato do primeiro "oi" até o orçamento aprovado pelo cliente num link sem login. O funil comercial acompanha a OS sozinho: depois que o motor chega, quem move o lead é a própria OS.

## Funil

`Novo lead` → `Motor recebido` → `Em orçamento` → `Aguardando aprovação` → `Aprovado` / `Perdido`

| Etapa do lead | Quando |
| --- | --- |
| `novo` | Lead criado (tela, formulário público ou webhook) e ainda sem OS |
| `motor_recebido` | OS aberta e na recepção (`recebida`) |
| `em_orcamento` | OS `em_analise` (Análise Dimensional e Diagnóstico e itens do orçamento) |
| `aguardando_aprovacao` | OS `aguardando_aprovacao` com o link enviado |
| `aprovado` | OS `aprovada` ou adiante |
| `perdido` | Marcado como perdido com motivo, OS cancelada ou orçamento recusado pelo link |

* O gatilho `os_sincronizar_lead` move o lead quando a situação da OS muda. Só `novo` ↔ `perdido` é manual.
* `criar_os` liga a OS ao lead: o lead indicado, ou o lead novo mais recente do mesmo cliente, ou cria um lead de canal `balcao` (assim o funil inclui quem chega direto no balcão). OS de garantia não entram no funil.
* Marcar como perdido um lead com OS ainda não aprovada cancela a OS com o mesmo motivo.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `leads` | nome, telefone (só dígitos), email, empresa, motor (texto livre), mensagem, canal, utm_source, utm_medium, utm_campaign, utm_content, utm_term, pagina_origem, ip_origem, etapa, etapa_desde, cliente_id, os_id, motivo_perda_id, perda_observacao, perdido_em, aprovado_em, responsavel_id | Etapa só muda por função ou gatilho. Exclusão só dono/admin e sem OS |
| `lead_historico` | lead_id, de, para, observacao, user_id | Gravado por gatilho a cada mudança de etapa e a cada novo contato do mesmo telefone |
| `motivos_perda` | nome, ordem, ativo | 7 motivos semeados em cada empresa |
| `servicos` | codigo, descricao, unidade, preco (cliente final), preco_oficina, preco_frotista, ativo | Tabela de preço por perfil: vazio usa o preço do cliente final. 14 serviços usuais semeados sem preço |
| `os_itens` | os_id, ordem, tipo (servico, peca), servico_id, descricao, quantidade, unidade, valor_unitario, origem_peca (retifica, cliente), valor_total (gerada) | Peça do cliente: valor 0, só conferência, não fatura. Editável só com a OS na recepção ou em análise |
| `integracoes_vendas` | tenant_id (chave), webhook_token (secreto), formulario_token (público) | Só dono e administrador leem |

Colunas novas em `ordens_servico`: `orcamento_desconto`, `orcamento_prazo_dias`, `orcamento_validade`, `orcamento_condicoes`, `orcamento_token`, `orcamento_enviado_em`, `orcamento_aprovado_em`, `orcamento_aprovacao` (jsonb: canal, nome, ip, user_agent, user_id), `orcamento_snapshot` (jsonb com itens e totais na hora da aprovação), `orcamento_recusado_em`, `orcamento_recusa_motivo`. Os campos do orçamento só mudam com a OS na recepção ou em análise.

## Regras do orçamento

* Enviar para aprovação (OS normal) exige ao menos um item e desconto menor ou igual ao subtotal. Gera um novo `orcamento_token` (48 hex) e marca `orcamento_enviado_em`.
* Total = serviços + peças da retífica − desconto. Peças do cliente aparecem no orçamento como "fornecidas pelo cliente", sem valor.
* Preço sugerido ao incluir um serviço vem do perfil do cliente (PF, oficina parceira, frotista); o atendente pode alterar.
* Voltar a OS para análise (revisar) invalida o link até o próximo envio.
* Aprovação pelo balcão (`avancar_os` para `aprovada`) grava canal `balcao`, quem registrou e o snapshot.

## Link público do orçamento

`/p/orcamento/[token]`, sem login e sem indexação.

* `orcamento_publico(token)` (anon) devolve empresa, primeiro nome do cliente, motor, itens, totais, prazo, validade, condições, diagnóstico e recomendações da Análise Dimensional e Diagnóstico concluída, situação (`aguardando`, `aprovado`, `recusado`, `vencido`, `em_revisao`) e o link de acompanhamento.
* `aprovar_orcamento_publico(token, nome, ip, user_agent)` e `recusar_orcamento_publico(token, motivo, ip)` só para `service_role`: a página chama pelo servidor, que lê o IP dos cabeçalhos do proxy. Assim ninguém grava IP falso chamando a API direto.
* Aprovar exige o nome de quem aprova e o aceite. Registra data, hora, IP e navegador, muda a OS para `aprovada` e grava o histórico. Orçamento vencido não pode ser aprovado.
* Recusar grava o motivo, marca o lead como perdido e a OS fica aguardando a decisão da retífica (revisar o orçamento ou cancelar). O cliente ainda pode aprovar depois.

## Entrada de leads

* **Tela:** `/vendas/leads/novo`.
* **Formulário público:** `/p/contato/[formulario_token]` para colocar no site ou em link de anúncio. Lê `utm_*` da URL, tem campo isca contra robôs e aceita no máximo 5 envios por IP por hora.
* **Webhook:** `POST /api/webhooks/leads` com `Authorization: Bearer <webhook_token>` e JSON `{ nome, telefone, email, empresa, motor, mensagem, canal, utm_source, utm_medium, utm_campaign, utm_content, utm_term, pagina_origem }` validado por Zod. Para n8n, Meta Lead Ads, landing pages.
* Mesmo telefone com lead aberto (novo até aguardando aprovação) não duplica: vira um registro "Novo contato" no histórico do lead.

## Indicadores

`indicadores_vendas(inicio, fim)`: leads no período, com motor recebido, orçamentos enviados, aprovados, perdidos, valor aprovado, conversão lead → orçamento → aprovado, e os mesmos números por canal e por campanha (`utm_campaign`).

## Telas

* `/vendas`: funil em colunas, indicadores do mês, novo lead
* `/vendas/leads/[id]`: dados, origem (UTM), histórico, cadastrar ou vincular cliente, abrir OS, perder e reabrir
* `/os/[id]`: card Orçamento (itens, desconto, prazo, validade, condições, totais, link e WhatsApp, registro da aprovação)
* `/configuracoes/servicos`: catálogo e tabela de preço por perfil
* `/configuracoes/vendas`: motivos de perda, link do formulário e webhook
* `/p/orcamento/[token]` e `/p/contato/[token]`: páginas públicas

## Papéis

* Leads, orçamento e envio: dono, administrador e atendente. O técnico também lança itens do orçamento (é quem sabe o serviço), mas não aprova nem perde leads.
* Catálogo de serviços, motivos de perda e integrações: dono e administrador.
* Contador e financeiro só leem.

## Pronto quando

- [ ] Lead do formulário público com UTM vira cliente, OS, orçamento e é aprovado pelo link sem login, com data, hora e IP
- [ ] Funil acompanha a OS sem ação manual
- [ ] Lead perdido exige motivo e cancela a OS não aprovada
- [ ] Peça do cliente aparece no orçamento sem valor
- [ ] Webhook com token errado é recusado
- [ ] Outra empresa não enxerga leads, itens, serviços nem integrações (teste pgTAP)
