# Módulo: Faturamento automático

Liga OS, financeiro, cobrança online e notas fiscais para que o fechamento não dependa de repetir trabalho em cada tela. Pedido do Charles em 24/12/2026: o cliente pagou, as notas saem sozinhas; também dá para faturar na mão, com o cliente pagando depois; e, se for boleto, o mesmo comando gera os boletos.

## Quando a nota sai sozinha

| Situação da OS | O que acontece |
| --- | --- |
| Pronta e toda paga | Notas emitidas na hora |
| Paga antes de ficar pronta | Emitidas quando ficar pronta |
| Pronta, com valor em aberto | Espera o pagamento, a entrega ou o botão **Faturar OS** |
| Entregue, mesmo com valor em aberto | Emitidas na entrega |
| OS de garantia ou sem valor | Nunca |

* Vale para o ambiente configurado: em homologação saem notas de teste. Ligar a produção não emite de uma vez o que ficou para trás; use **Faturar OS**.
* Nasce **desligada** (decisão do Charles em 25/12/2026) e é ligada em `/configuracoes/fiscal`. Desligada, só o botão emite.
* Faltou um dado (NCM, endereço, código IBGE)? A OS fica como "conferir", aparece no painel com o que falta e é tentada de novo a cada 10 minutos, por até 30 dias. Correção do contador não é sobrescrita.
* Nota rejeitada não é reenviada sozinha: alguém corrige e envia.

## Faturar OS

Disponível para dono, administrador e financeiro, com a OS pronta ou entregue. Num comando:

1. divide a conta em parcelas a partir do primeiro vencimento;
2. cria boleto, Pix, cartão ou "o cliente escolhe" no Asaas para cada parcela, ou deixa a prazo sem cobrança;
3. emite as notas;
4. se marcado, envia os links ao cliente por e-mail.

Se uma cobrança falhar, as outras ficam. Clicar de novo completa só o que falta. Parcelas já combinadas e contas com cobrança aberta não mudam.

## Custos e resultado da OS

`resultado_os` soma: valor aprovado, custo das peças da retífica (o da baixa no estoque), contas a pagar lançadas como custo da OS (`lancamentos.custo_os_id`), taxas da cobrança online e imposto estimado do Simples (alíquota das notas de produção). Mão de obra própria e despesas fixas ficam de fora.

## Cadastro sem repetição

* `/os/nova` cadastra cliente e motor na mesma tela, aproveitando o texto digitado na busca.
* CEP: ViaCEP e, se não responder, BrasilAPI. Consulta só quando o CEP muda. "Não sei o CEP" procura pela rua.
* CNPJ: BrasilAPI (cadastro público da Receita). Completa só campos vazios e avisa se o CNPJ não está ativo. CPF não tem consulta pública.
* As consultas saem do navegador. Sem resposta, tudo pode ser digitado.

## Como funciona por dentro

* Gatilhos em `lancamentos` e `ordens_servico` gravam a OS na tabela `faturamentos` na mesma transação do pagamento ou da entrega. Assim nenhum pagamento se perde se o serviço de notas estiver fora do ar.
* `src/lib/fiscal/faturamento.ts` esvazia a fila: logo após a ação (`after`) e na rotina de 5 minutos.
* `faturamento_reservar` marca antes de processar e `fiscal_reservar_envio` tira a nota de rascunho, então duas instâncias não enviam a mesma nota.

| Tabela | Conteúdo | Escrita |
| --- | --- | --- |
| `faturamentos` | OS, motivo, ambiente, situação (`pendente`, `conferir`, `concluido`) e o que falta | Só funções do banco |

Testes: `supabase/tests/database/10_faturamento.test.sql` e `tests/e2e/fase5b.e2e.mjs`.
