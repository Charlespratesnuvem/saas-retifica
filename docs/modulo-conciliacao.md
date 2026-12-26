# Módulo: Conciliação bancária

Compara o extrato do banco com as contas do Financeiro. O que tem par certo é resolvido sozinho; o resto vira uma lista curta para conferir. Pedido do Charles em 26/12/2026: Asaas como fonte principal, lido automaticamente, e envio do extrato do Cora enquanto a retífica não muda de banco.

## De onde vem o extrato

| Fonte | Como chega |
| --- | --- |
| Asaas (conta conectada em Cobrança online) | O servidor lê `GET /financialTransactions` de hora em hora e no botão "Atualizar agora". Começa no dia da conexão. A chave precisa da permissão `FINANCIAL_TRANSACTION:READ` |
| Cora ou outro banco | Arquivo OFX enviado na tela. No Cora: Ver extrato, Exportar extrato, formato OFX. A conta é criada pelo número que vem no arquivo |

Enviar o mesmo período de novo não duplica: a linha é reconhecida pelo código do banco e, no OFX, também por data, valor e descrição, porque alguns bancos trocam o código a cada arquivo. Extrato de cartão de crédito é recusado. Lançamento futuro é deixado de fora.

## O que o sistema resolve sozinho

1. **Cobrança do Asaas:** a linha tem o número da cobrança. Liga na conta que ela pagou. Se o aviso de pagamento se perdeu, consulta a cobrança, dá a baixa e concilia.
2. **Taxa da cobrança:** já está descontada no resumo, então só é marcada como conferida. Outras taxas do Asaas viram despesa paga em "Taxas bancárias".
3. **Estorno total:** a entrada e a devolução se anulam.
4. **Conta já paga à mão:** mesmo valor, até 7 dias de diferença e cliente, fornecedor ou OS citado pelo banco. Sem citação, só se for a única conta e o único movimento com aquele valor, com até 3 dias.
5. **Conta em aberto:** dá baixa quando o valor é igual **e** o banco cita o cliente, o fornecedor (nome ou documento) ou o número da OS **e** não há outra conta possível. Entre parcelas iguais da mesma conta, paga a mais antiga. A baixa pode liberar as notas da OS, por isso valor igual sozinho nunca basta.

Não dá baixa sozinho quando a conta tem cobrança online aberta (o cliente poderia pagar duas vezes), quando a conta foi lançada depois do pagamento ou vence mais de 45 dias depois.

A rotina roda a cada 5 minutos também sobre o que ficou pendente: conta lançada depois do extrato acha o par.

## O que a pessoa resolve

| Ação | Efeito |
| --- | --- |
| É esta | Liga na conta sugerida e dá baixa se estiver aberta |
| Escolher contas | Busca e marca uma ou várias. Se a soma não bate, diz o que é a diferença: desconto, continua em aberto, juros ou taxa (maquininha) |
| É taxa do banco | Para tarifa, taxa e IOF: lança a despesa paga com um toque |
| Lançar no Financeiro | Cria a conta já paga, com categoria |
| Transferência entre contas | Não é receita nem despesa. A outra ponta sai junto |
| Ignorar | Exige motivo |
| Desfazer | Reabre a conta que a conciliação baixou e cancela a que ela criou. A rotina não mexe mais nessa linha |

Desfazer o pagamento no Financeiro, ou o estorno pela cobrança, devolve a linha para a lista. A tela avisa quando um movimento parece pagamento em dobro.

## Tabelas

| Tabela | Campos principais |
| --- | --- |
| `contas_bancarias` | origem (`ofx`, `cobranca`), integracao_id, identificacao, nome, saldo, saldo_em, extrato_ate, sincronizado_em, erro |
| `extrato_linhas` | conta_id, externo_id (único por conta), data, valor (negativo = saída), descricao, natureza, cobranca_externa_id, situacao (`pendente`, `conciliada`, `ignorada`), motivo, automatica, travada |
| `extrato_vinculos` | linha_id, lancamento_id (único), deu_baixa, criou |

Leitura pelo RLS; escrita só por função. `extrato_conciliar` faz a parte automática; `conciliar_linha`, `lancar_da_linha`, `ignorar_linha` e `desfazer_conciliacao` são as ações da tela.

Outro serviço de cobrança passa a ter o extrato lido implementando `listarExtrato` no adaptador (`src/lib/cobranca/tipos.ts`).

## Papéis

Dono, administrador e financeiro conferem. Contador consulta. Atendente e técnico não veem o extrato.

## Tela

`/financeiro/conciliacao`: contas com saldo e última leitura, envio do OFX, abas Para conferir, Conferidos e Sem efeito. O Painel mostra quantos movimentos esperam conferência, e a conta paga mostra em que movimento do banco ela foi conferida.

## Fica para depois

* Ler o Cora direto pela API (exige certificado e plano do banco; perde o sentido com a mudança para o Asaas)
* Taxas por bandeira de cartão, para prever o repasse da maquininha
* Regras por fornecedor ("todo débito da CPFL é conta de luz")
