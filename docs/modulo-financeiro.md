# Módulo: Financeiro (Fase 4)

Financeiro simples para o dia a dia, ligado às OS e às compras, com um serviço de cobrança externo para gerar Pix, boleto e cartão e dar baixa sozinho. Escolha do Charles em 23/12/2026: módulo próprio simples + Asaas, **sem ficar preso ao Asaas** (outro serviço de cobrança entra como mais um adaptador).

## O que entra e o que fica para depois

| Entra na Fase 4 | Fica para depois |
| --- | --- |
| Contas a receber e a pagar, parcelas, contas que se repetem | Conciliação bancária (feita em 26/12/2026, ver `modulo-conciliacao.md`) |
| Conta a receber criada na aprovação da OS | DRE, centros de custo e lucro por OS |
| Contas a pagar criadas pelas duplicatas da nota de compra | Tabela de taxas por bandeira de cartão |
| Resumo do mês: recebido, pago, saldo, a receber, a pagar, atrasado | Assinatura do próprio SaaS |
| Cobrança por Pix, boleto ou cartão com baixa automática | Outros serviços de cobrança além do Asaas (a estrutura já aceita) |

Os dados que os itens da segunda coluna precisam (custo da peça na OS, forma de pagamento, valor líquido) já ficam gravados.

## Regras

* Lançamento só muda por função do banco. Ninguém altera valor, situação ou baixa direto.
* Situações: `aberto`, `pago`, `cancelado`. "Atrasado" é calculado: aberto com vencimento antes de hoje (São Paulo).
* **OS:** ao virar `aprovada` (balcão ou link), a OS normal com total maior que zero gera uma conta a receber com o valor do orçamento aprovado. Vencimento: previsão de entrega; sem ela, hoje + prazo do orçamento; sem os dois, hoje + 7 dias. Nunca no passado. OS de garantia não gera. Peça do cliente não tem valor, então não entra. Se a OS for cancelada, as contas abertas dela são canceladas.
* OS aprovada antes desta fase: a migração gera a conta das que ainda não foram entregues. Para as entregues há o botão "Gerar conta a receber" na OS.
* **Nota de compra:** ao lançar a nota no estoque, cada duplicata vira uma conta a pagar; sem duplicatas, uma conta com o total da nota e vencimento na emissão. Estornar a nota cancela as contas abertas e é recusado se alguma já foi paga.
* **Parcelar:** uma conta aberta pode virar entrada + N parcelas mensais. A soma é sempre igual ao valor original (os centavos que sobram vão na última).
* **Baixa manual:** data, valor e forma. Valor maior é juros; valor menor exige escolher entre dar desconto ou manter o restante em aberto (vira outra conta).
* Desfazer baixa manual exige motivo. Baixa feita pela cobrança não se desfaz à mão: vem do estorno no serviço de cobrança.
* Conta com cobrança aberta não pode ser editada, parcelada, cancelada nem baixada à mão. Primeiro cancela-se a cobrança, para o cliente não pagar duas vezes.

## Serviço de cobrança (Asaas e outros)

O app fala com uma interface (`src/lib/cobranca/tipos.ts`): conferir conta, criar, buscar, cancelar cobrança, configurar o webhook e traduzir o aviso recebido. O Asaas é `src/lib/cobranca/asaas.ts`. Para ligar outro serviço: um arquivo novo com a mesma interface, uma linha em `src/lib/cobranca/index.ts` e uma rota de webhook de poucas linhas. O banco guarda o nome do serviço como texto e as situações já traduzidas, então não muda.

* Cada empresa conecta **a própria conta** com a chave de API, em `/configuracoes/cobranca`. Há ambiente de teste (sandbox) e produção. A conta pode ser trocada depois (por exemplo, de pessoa física para jurídica): as cobranças antigas continuam ligadas à conta em que nasceram e os avisos dela continuam dando baixa.
* A chave é cifrada no servidor (AES-256-GCM, `CREDENCIAIS_CHAVE`) em tabela que nenhum usuário lê. A tela só mostra a conta conectada.
* Ao conectar, o app cria o webhook na conta sozinho, com um token aleatório do qual só o hash fica no banco.

### Situações da cobrança

| Situação | Significado | Conta a receber |
| --- | --- | --- |
| `criando` | Pedido enviado, sem resposta certa. "Tentar de novo" procura pela referência antes de criar, para não duplicar | aberta |
| `pendente` / `vencida` | Aguardando o cliente | aberta |
| `confirmada` | Paga, dinheiro ainda não liberado (cartão) | **paga** |
| `recebida` | Dinheiro na conta | **paga** |
| `cancelada` / `erro` | Não vale mais / recusada pelo serviço | aberta |
| `estornada` | Devolvida ao cliente | volta a aberta |
| `contestada` | Cliente contestou no cartão | continua paga, com alerta |

### Webhook

`POST /api/webhooks/asaas`. O cabeçalho `asaas-access-token` identifica a conexão (e a empresa); nada do corpo escolhe a empresa. O evento é gravado com o id único do Asaas: evento repetido não faz nada. Evento fora de ordem não faz a cobrança voltar para trás. Se o processamento falhar, o evento fica guardado com o erro e a resposta é 200, para o Asaas não pausar a fila; a tela de configuração mostra quantos falharam. O botão "Atualizar situação" consulta o serviço na hora, para quando um aviso se perder.

Pagamento que chega para uma conta já paga ou cancelada não altera a conta: a cobrança fica com um alerta para a retífica conferir.

Notificações do Asaas ao cliente ficam desligadas (são cobradas à parte); a retífica envia o link pelo WhatsApp.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `lancamentos` | tipo (`receber`, `pagar`), origem (`manual`, `os`, `nota_entrada`), descricao, categoria, valor, vencimento, status, parcela, parcelas, grupo_id, cliente_id, fornecedor_id, os_id, nota_entrada_id, pago_em, valor_pago, forma_pagamento, cobranca_id (quem deu a baixa), observacao | Leitura pelo RLS, escrita só por função |
| `integracoes_cobranca` | provedor, ambiente (`teste`, `producao`), conta_externa_id, conta_nome, ativo, webhook_ok | Uma ativa por empresa |
| `integracoes_cobranca_credenciais` | chave_cifrada, webhook_token_hash, webhook_externo_id | Só `service_role` |
| `cobranca_clientes` | integracao_id, cliente_id, externo_id | Evita duplicar o cliente no serviço |
| `cobrancas` | lancamento_id, integracao_id, externo_id, metodo (`livre`, `pix`, `boleto`, `cartao`), status, valor, valor_liquido, vencimento, link_pagamento, link_boleto, pago_em, alerta, erro | Uma aberta por lançamento |
| `cobranca_eventos` | integracao_id, evento_externo_id (único por conexão), tipo, payload, erro | Só `service_role`; o corpo tem dados do cliente |

## Telas

* `/financeiro`: resumo do mês, abas A receber e A pagar, filtros (abertas, atrasadas, pagas, todas), busca e mês
* `/financeiro/novo`: conta a receber ou a pagar, à vista, parcelada ou que se repete todo mês
* `/financeiro/[id]`: dados, baixa, parcelar, cancelar, cobrança (criar, copiar link, WhatsApp, atualizar, cancelar)
* `/os/[id]`: card Financeiro com as contas da OS, quanto foi pago e quanto falta
* `/configuracoes/cobranca`: conectar, trocar e desconectar o serviço de cobrança

## Papéis

* Dono, administrador e financeiro: tudo. Conectar o serviço de cobrança: só dono e administrador.
* Atendente: só contas a receber (lança, dá baixa, parcela e cobra o cliente no balcão). Não vê contas a pagar nem desfaz baixa.
* Contador: só consulta. Técnico: não vê o financeiro.

## Pronto quando

- [x] Aprovar a OS cria a conta a receber com o valor aprovado
- [x] Lançar nota de compra cria as contas a pagar pelas duplicatas
- [x] Pagamento confirmado no serviço de cobrança dá baixa sozinho, uma vez só, mesmo com aviso repetido
- [x] Webhook com token errado é recusado e uma conexão não mexe em cobrança de outra empresa
- [x] Outra empresa não enxerga lançamentos, cobranças nem conexões (teste pgTAP)
- [x] Atendente não vê contas a pagar; técnico não vê nada do financeiro
