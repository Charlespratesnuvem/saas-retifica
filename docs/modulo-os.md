# Módulo: Ordem de Serviço, recepção e chão de fábrica (Fase 1)

Entregas: **1b** (implementado) OS, recepção com checklist e fotos, fluxo de situação e histórico; **1c** Análise Dimensional e Diagnóstico com PDF; **1d** Kanban de chão de fábrica com tempos por operador e portal do cliente.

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
| `os_itens` (Fase 2) | tipo (servico, peca), descricao, quantidade, valor_unitario, origem_peca (retifica, cliente), produto_id | `check`: peça do cliente tem valor 0 e sem produto |
| `os_etapas` | os_id, etapa, operador_id, iniciada_em, finalizada_em, duracao_min, observacao | Uma linha por passagem |

## Regras da 1b

* Concluir a recepção (`recebida` → `em_analise`) exige todas as linhas do checklist conferidas e o mínimo de fotos da recepção.
* Aprovar, cancelar e entregar: dono, administrador e atendente. Demais passos: também o técnico. Contador só lê.
* Cancelamento só até a aprovação e com motivo.
* Fotos comprimidas no navegador (lado maior 1600 px, JPEG) e enviadas por Server Action (limite 4 MB); exibidas por URL assinada de 1 hora.

## Análise Dimensional e Diagnóstico

| Tabela | Campos principais |
| --- | --- |
| `tolerancias` | modelo_motor_id, componente, medida, unidade, valor_nominal, minimo, maximo, limite_servico |
| `analises_dimensionais` | os_id, modelo_motor_id, status, executada_por, concluida_em, diagnostico, recomendacoes |
| `analise_medicoes` | analise_id, tolerancia_id, posicao, leitura_a, leitura_b, valor_calculado, resultado (dentro, limite, fora) |

* O técnico digita leituras brutas; o sistema calcula ovalização e conicidade e compara com a tolerância.
* PDF "Análise Dimensional e Diagnóstico" gerado no servidor com `@react-pdf/renderer`.

## Kanban de chão de fábrica

`Desmontagem` → `Lavagem Química` → `Análise Dimensional` → `Usinagem` → `Montagem` → `Controle de Qualidade` → `Pronto / Expedição`. Arrastar fecha a etapa atual e abre a próxima; voltar conta como retrabalho interno.

## Portal do cliente

`src/app/p/os/[token]`: etapa atual, linha do tempo e fotos liberadas por URLs assinadas de 1 hora. Atualiza a cada 60 segundos.

## Telas

* `/os`, `/os/nova` (assistente em 4 passos), `/os/[id]` (abas), `/producao`, `/configuracoes/checklist`

## Pronto quando

- [ ] Uma OS de teste vai da recepção até `entregue` pelas 7 etapas
- [x] Sem as fotos mínimas a OS não avança
- [ ] Relatório de tempos por operador e etapa
- [ ] PDF da Análise Dimensional e Diagnóstico com medidas, tolerâncias e resultado
- [ ] Portal funciona sem login e não mostra fotos não liberadas
