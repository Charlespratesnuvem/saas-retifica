# Módulo: Ordem de Serviço, recepção e chão de fábrica (Fase 1, aguardando validação)

A OS nasce na recepção com fotos obrigatórias, recebe a Análise Dimensional e Diagnóstico, percorre as 7 etapas do chão de fábrica com operador e tempo registrados e é acompanhada pelo cliente num link público.

## Situação geral

`recebida` → `em_analise` → `aguardando_aprovacao` → `aprovada` → `em_execucao` → `pronta` → `entregue`, com `cancelada` possível até a aprovação.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `ordens_servico` | numero, tipo (normal, garantia), os_origem_id, cliente_id, motor_id, status, etapa_atual, relato_cliente, km_motor, data_entrada, previsao_entrega, data_entrega, responsavel_id, public_token | `numero` via `next_number('os')` |
| `checklist_modelos` | nome, itens, fotos_minimas | Padrão de 4 fotos mínimas |
| `os_checklist_itens` | os_id, item, recebido, estado, observacao | Conferência na recepção |
| `os_fotos` | os_id, etapa, storage_path, legenda, visivel_portal, enviada_por | Bucket privado `os-fotos`, caminho `{tenant_id}/os/{os_id}/{arquivo}` |
| `os_itens` | tipo (servico, peca), descricao, quantidade, valor_unitario, origem_peca (retifica, cliente), produto_id | `check`: peça do cliente tem valor 0 e sem produto |
| `os_etapas` | os_id, etapa, operador_id, iniciada_em, finalizada_em, duracao_min, observacao | Uma linha por passagem |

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
- [ ] Sem as fotos mínimas a OS não avança
- [ ] Relatório de tempos por operador e etapa
- [ ] PDF da Análise Dimensional e Diagnóstico com medidas, tolerâncias e resultado
- [ ] Portal funciona sem login e não mostra fotos não liberadas
