# Módulo: Assistente e Relatórios

Pedido do Charles em 24/12/2026: "um agente que consiga administrar e me dar relatórios do sistema". São duas partes: relatórios que saem sozinhos, sem inteligência artificial e sem custo, e um assistente (Claude, da Anthropic) que responde perguntas e prepara ações.

## Regras

* Só dono e administrador usam. O dono recebe o resumo do dia por e-mail, se ligar.
* **O assistente nunca grava direto.** Ele propõe; a ação só acontece quando a pessoa toca em Confirmar. Proposta vale por 24 horas e só para quem perguntou.
* O texto do cartão de confirmação é montado pelo servidor com os dados do banco, não pelo modelo. Texto que veio de fora (mensagem de lead, relato do cliente) não consegue disfarçar uma ação.
* Leitura e ação usam a sessão do usuário: valem o RLS, os papéis e as regras das funções que as telas já usam. O assistente não tem acesso a mais nada, nem SQL livre.
* Não cancela OS, não estorna pagamento, não emite nem cancela nota, não mexe em usuários. Isso continua nas telas.
* Usa sempre "Análise Dimensional e Diagnóstico".
* Os dados consultados para responder são enviados à Anthropic. A tela de configuração avisa. Os campos de CPF, CNPJ, telefone e e-mail não entram nas consultas; nomes, valores e descrições entram.

## Relatório

`relatorio_empresa(tenant, inicio, fim)` devolve um JSON com vendas, operação, financeiro, estoque, fiscal e pendências. É a fonte única da tela, do e-mail e do assistente, então os números sempre batem.

* **Período:** orçamentos enviados e aprovados, OS abertas e entregues, voltas de etapa, recebido, pago, notas autorizadas em produção.
* **Agora:** OS em andamento por situação, OS atrasadas, prontas esperando retirada, orçamentos parados há mais de 3 dias, contas em atraso, contas que vencem em 7 dias, peças a comprar, notas rejeitadas, vencimento do certificado.

## Resumo diário por e-mail

A cada 5 minutos `src/instrumentation.ts` reserva no banco as empresas com o resumo ligado cuja hora já chegou (São Paulo) e que ainda não receberam hoje. A reserva é gravada antes do envio: melhor perder um resumo do que mandar dois. Falha aparece na configuração. Traz o dia anterior, o mês até ontem e as pendências.

## Assistente

* API de mensagens da Anthropic, chamada pelo próprio app: a conversa fica no nosso banco. Modelo `claude-opus-5-6`.
* Cada empresa conecta a própria chave, cifrada como a do Asaas (`CREDENCIAIS_CHAVE`).
* Limites: 100 perguntas por dia por empresa, 12 rodadas de consulta por pergunta, 40 perguntas por conversa.
* O histórico enviado ao modelo só cresce, nunca é reescrito (exigência do modelo). O resultado das ações confirmadas entra na pergunta seguinte.
* Uma conversa responde a uma pergunta por vez. Se a resposta falhar, nada é gravado e a pessoa pode repetir.

| Consulta | Ação proposta |
| --- | --- |
| relatório do período, OS (busca e detalhe), contas, clientes, peças, leads, notas fiscais, tempos da equipe, vendas por canal | lançar conta, dar baixa, mudar vencimento, mudar previsão de entrega, avançar a situação da OS |

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `assistente_config` | conectado, resumo_diario, resumo_hora, resumo_ultimo, resumo_erro | Leitura por dono e administrador; escrita por função |
| `assistente_credenciais` | chave_cifrada | Só `service_role` |
| `assistente_conversas` | user_id, titulo, ocupada_em | Cada um vê só as suas |
| `assistente_mensagens` | conversa_id, papel, conteudo (blocos da API), texto, tokens | Só o servidor escreve; o usuário lê só o texto |
| `assistente_acoes` | conversa_id, tipo, dados, resumo, status, erro | Só o servidor escreve |

## Telas

* `/relatorios`: relatório do período, com atalhos (hoje, 7 dias, mês, mês anterior) e impressão
* `/assistente`: conversa, com cartões para confirmar ou recusar
* `/configuracoes/assistente`: chave, resumo diário e consumo do mês

## Fora desta entrega

WhatsApp, voz, metas e comparação entre períodos, agente agindo sem confirmação.

## Pronto quando

- [x] O relatório da tela, do e-mail e do assistente usa a mesma função
- [x] Nenhuma ação grava antes da confirmação, e confirmar duas vezes executa uma vez
- [x] Outra empresa, e outro usuário da mesma empresa, não veem a conversa (teste pgTAP)
- [x] Resumo diário sai uma vez por dia
