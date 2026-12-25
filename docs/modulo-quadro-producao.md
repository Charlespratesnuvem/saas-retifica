# Módulo: Quadro de produção (parte 1 de 4)

**Situação: especificação em revisão pelo Charles. Nada implementado.**

O quadro passa a ter as colunas que a oficina já usa no Trello, com entrada curta para serviço já autorizado, lista "ligar hoje" e faturamento no fim. Partes seguintes: (2) serviços por componente, (3) autorização parcial e peças a trazer, (4) conferência na bancada.

## Colunas

A coluna é calculada a partir da situação da OS, da etapa e dos campos novos. Não vira um segundo estado gravado.

| Coluna | Condição |
| --- | --- |
| Lavação | `em_analise`, etapa `lavagem_quimica` |
| Diagnóstico | `em_analise`, etapa `analise_dimensional`, análise não concluída |
| Orçamento | `em_analise`, análise concluída |
| Aguardando autorização | `aguardando_aprovacao`, sem recusa |
| Aguardando peças | `aprovada` ou `em_execucao`, com `aguardando_pecas_desde` |
| Usinagem | `aprovada` (etiqueta "na fila") ou `em_execucao` em `usinagem` |
| Conferência | `em_execucao`, etapa `controle_qualidade` |
| Pronto, a faturar | `pronta` ou `entregue`, tipo normal, com valor, sem `faturada_em` |
| Faturado, a retirar | `pronta`, com `faturada_em`, ou garantia / sem valor |

* Fora do quadro: `cancelada` e `entregue` já faturada (ou que não se fatura).
* `recebida` aparece num aviso acima do quadro. `aguardando_aprovacao` recusada aparece na lista "Não autorizados, a retirar".
* `desmontagem` e `montagem` são opcionais por empresa e nascem desligadas. Desligadas, a OS começa em `lavagem_quimica` e vai de `usinagem` para `controle_qualidade`. OS que já está numa etapa desligada continua visível até sair dela.

## Banco

| Onde | Mudança |
| --- | --- |
| `ordens_servico` | `entrada` (`completa`, `autorizada`), `aguardando_pecas_desde`, `aguardando_pecas_nota`, `faturada_em`, `contato_proximo_em`, `numero_externo` (número da OS no Master Key, opcional, único por empresa quando preenchido) |
| `quadro_config` (nova, uma por empresa) | `usa_desmontagem`, `usa_montagem`, `usa_numero_externo` (nasce ligado enquanto a oficina usa o Master Key), `dias_contato` (padrão 1, 3, 7), `dias_decisao` (padrão 15) |
| `os_contatos` (nova) | `os_id`, `resultado` (`nao_atendeu`, `vai_pensar`, `retornar_em`, `autorizou`, `recusou`), `observacao`, `retornar_em`, `user_id`, `created_at` |

Tabelas novas com `tenant_id`, RLS, escrita só por função e teste de isolamento.

## Funções

* `criar_os_autorizada(...)`: cria a OS com itens e preço, exige ao menos 1 foto antes de liberar e registra quem autorizou e o canal (`balcao`, `telefone`, `whatsapp`) em `orcamento_aprovacao`. Grava o snapshot e termina em `aprovada`, para os gatilhos de estoque, financeiro e funil agirem como hoje. Só dono, administrador e atendente.
* `avancar_os` e `mover_etapa`: respeitam as etapas ligadas. OS de entrada `autorizada` pode voltar para `em_analise`, o que exige tratar a reserva de estoque e a conta a receber já criadas.
* `registrar_contato(...)`: grava a ligação e calcula `contato_proximo_em`. Data em fim de semana passa para segunda.
* `marcar_falta_peca` e `marcar_peca_chegou`.
* `faturada_em` é gravada quando o faturamento termina: `faturar_os` sem notas, ou notas todas autorizadas. Nota pendente ou rejeitada mantém a OS em "Pronto, a faturar".
* `portal_os`: nomes novos das etapas.

## Telas

* `/producao`: nove colunas, aviso de entradas, botões "Ligar hoje" e "Não autorizados".
* `/os/nova`: pergunta inicial e entrada curta.
* `/os` e cartão do quadro: mostram e buscam pelo número no Master Key.
* `/painel`: resumo da lista "ligar hoje".
* `/configuracoes/quadro`: etapas opcionais e prazos.

## Migração

OS abertas são distribuídas pela regra das colunas. OS em `desmontagem` passam para `lavagem_quimica`, e em `montagem` para `controle_qualidade`. OS antigas `entregue` recebem `faturada_em`, para não voltarem ao quadro.

## Em aberto

* A oficina cobra análise ou lavação quando o cliente não autoriza?

## Pronto quando

- [ ] Peça já autorizada entra e chega à Usinagem sem análise
- [ ] Peça não autorizada, avulsa ou motor, não chega à Usinagem sem análise e autorização
- [ ] Orçamento sem resposta aparece em 1, 3 e 7 dias, e em 15 pede decisão
- [ ] Recusado sai da coluna com motivo e segue visível até a retirada
- [ ] OS entregue sem faturar continua no quadro
- [ ] Outra empresa não enxerga contatos nem configuração (pgTAP)
