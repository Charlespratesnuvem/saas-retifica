# Módulo: Ordem de Serviço, recepção e chão de fábrica (Fase 1)

Entregas: **1b** (implementado) OS, recepção com checklist e fotos, fluxo de situação e histórico; **1c** (implementado) Análise Dimensional e Diagnóstico com PDF; **1d** (implementado) Kanban de chão de fábrica com tempos por operador e portal do cliente.

A OS nasce na recepção com fotos obrigatórias, recebe a Análise Dimensional e Diagnóstico, percorre as 7 etapas do chão de fábrica com operador e tempo registrados e é acompanhada pelo cliente num link público.

## Situação geral

`recebida` → `em_analise` → `aguardando_aprovacao` → `aprovada` → `em_execucao` → `pronta` → `entregue`, com `cancelada` possível até a aprovação.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `ordens_servico` | numero, tipo (normal, garantia), os_origem_id, cliente_id, motor_id, status, etapa_atual, relato_cliente, km_motor, fotos_minimas, data_entrada, previsao_entrega, data_entrega, motivo_cancelamento, responsavel_id, public_token | Criada só por `criar_os()`; situação só por `avancar_os()`; motor precisa ser do cliente |
| `checklist_modelos` | nome, itens (text[]), fotos_minimas, padrao | Modelo "Motor completo" com 20 itens e 4 fotos semeado em cada empresa |
| `os_checklist_itens` | os_id, ordem, item, recebido (nulo = não conferido), estado, observacao | Itens do cliente: não entram em estoque nem em nota. Editável só na recepção |
| `os_fotos` | os_id, etapa, storage_path, legenda, visivel_portal, enviada_por | Bucket privado `os-fotos`, caminho `{tenant_id}/os/{os_id}/{arquivo}` conferido no banco e no Storage. Fotos da recepção não podem ser apagadas depois de concluída |
| `os_historico` | os_id, de, para, observacao, user_id | Linha do tempo gravada por `criar_os` e `avancar_os` |
| `os_itens` (Fase 2) | tipo (servico, peca), servico_id, descricao, quantidade, valor_unitario, origem_peca (retifica, cliente), valor_total | Peça do cliente tem valor 0. Detalhes em [modulo-vendas.md](modulo-vendas.md) |
| `os_etapas` | os_id, etapa, operador_id, iniciada_em, finalizada_em, duracao_min (gerada), retrabalho, observacao | Uma linha por passagem, aberta e fechada pelo gatilho `os_registrar_etapa` sempre que `etapa_atual` muda; só uma aberta por OS |

## Regras da 1b

* Concluir a recepção (`recebida` → `em_analise`) exige todas as linhas do checklist conferidas e o mínimo de fotos da recepção.
* Aprovar, cancelar e entregar: dono, administrador e atendente. Demais passos: também o técnico. Contador só lê.
* Cancelamento só até a aprovação e com motivo.
* Fotos comprimidas no navegador (lado maior 1600 px, JPEG) e enviadas por Server Action (limite 4 MB); exibidas por URL assinada de 1 hora.

## Análise Dimensional e Diagnóstico

| Tabela | Campos principais |
| --- | --- |
| `tolerancias` | modelo_motor_id, ordem, componente, medida, tipo (diametro, simples), unidade, posicoes, valor_nominal, minimo, maximo, max_ovalizacao, max_conicidade, ativo |
| `analises_dimensionais` | os_id (uma por OS), modelo_motor_id, status (em_andamento, concluida), diagnostico, recomendacoes, executada_por, concluida_em |
| `analise_medicoes` | analise_id, tolerancia_id, posicao, leituras[], cópia dos limites da ficha, valor, ovalizacao, conicidade, resultado (dentro, fora; nulo sem limite) |

* Diâmetro: 4 leituras por posição (topo X, topo Y, base X, base Y). Valor = maior leitura; ovalização = maior |X − Y|; conicidade = maior |topo − base|. Fora se a menor leitura < mínimo, a maior > máximo, ou ovalização/conicidade acima do limite.
* Leitura única: compara com mínimo e máximo.
* O gatilho `calcular_medicao` copia os limites da ficha para a medição: mudar a ficha depois não altera análises feitas.
* `criar_ficha_padrao(modelo)` cria 8 medidas usuais sem valores (a retífica preenche pelo manual do fabricante).
* Fluxo: `iniciar_analise` (OS em análise), medições e diagnóstico pelo técnico, `concluir_analise` exige ao menos uma medição e diagnóstico; `reabrir_analise` só dono/admin e com a OS ainda em análise. `avancar_os` exige a análise concluída para enviar à aprovação (exceto OS de garantia).
* Etapas acompanham a situação: em análise começa na desmontagem; aguardando aprovação fica em Análise Dimensional; em execução começa na usinagem; pronta e entregue em expedição.
* PDF "Análise Dimensional e Diagnóstico" gerado no servidor com `@react-pdf/renderer` em `/os/[id]/analise/pdf`.

## Kanban de chão de fábrica

`Desmontagem` → `Lavagem Química` → `Análise Dimensional` → `Usinagem` → `Montagem` → `Controle de Qualidade` → `Pronto / Expedição`. Arrastar (ou usar as setas) chama `mover_etapa`, que fecha a etapa atual e abre a próxima; voltar conta como retrabalho.

* Em análise: só entre desmontagem, lavagem e Análise Dimensional.
* Aguardando aprovação: parada em Análise Dimensional.
* Aprovada: ir para usinagem inicia a execução.
* Em execução: entre usinagem, montagem e controle de qualidade; ir para expedição marca a OS como pronta.
* Pronta: voltar da expedição reabre a execução.
* `assumir_etapa` troca o operador da etapa aberta para quem clicou.
* `/producao/relatorio`: `relatorio_tempos(inicio, fim)` soma passagens, retrabalhos, tempo total e médio por operador e etapa.

## Portal do cliente

`src/app/p/os/[token]`: etapa atual, linha do tempo e fotos liberadas por URLs assinadas de 1 hora. Atualiza a cada 60 segundos.

* `portal_os(token)` (liberada ao papel anônimo) devolve só número, situação, etapas, primeiro nome do cliente, motor, contato da empresa e fotos com `visivel_portal`. OS cancelada não aparece.
* As URLs das fotos são assinadas no servidor com a chave de serviço; a página não é indexada e não envia referer.
* Na OS: link para copiar e botão para enviar pelo WhatsApp do cliente.

## Telas

* `/os`, `/os/nova` (assistente em 4 passos), `/os/[id]` (abas), `/producao`, `/configuracoes/checklist`

## Pronto quando

- [x] Uma OS de teste vai da recepção até `entregue` pelas 7 etapas
- [x] Sem as fotos mínimas a OS não avança
- [x] Relatório de tempos por operador e etapa
- [x] PDF da Análise Dimensional e Diagnóstico com medidas, tolerâncias e resultado
- [x] Portal funciona sem login e não mostra fotos não liberadas
