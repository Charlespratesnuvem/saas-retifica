# Módulo: Peças e Estoque (Fase 3)

Controla as peças que a retífica compra e revende. Só **peças fornecidas pela retífica** mexem no estoque: entram pela nota de compra (XML), ficam reservadas quando o orçamento é aprovado e saem quando a OS fica pronta. **Peças fornecidas pelo cliente** continuam só como conferência na OS: não têm valor, não reservam e não baixam nada.

## Regras

* O saldo e o custo médio só mudam por movimento (`estoque_movimentos`), gravado por funções do banco. Ninguém edita saldo direto.
* **O saldo nunca fica negativo** (decisão do Charles, 06/12/2026). Se faltar peça quando a OS vai para `pronta`, a OS não avança e a mensagem diz qual peça e quanto falta. O mesmo vale para ajuste e estorno de nota.
* Custo médio ponderado: na entrada, `novo = (saldo × custo atual + quantidade × custo da entrada) / (saldo + quantidade)`. Com saldo zero, o custo médio passa a ser o custo da entrada. Saídas não mudam o custo médio e gravam o custo médio do momento no item da OS (base do lucro por OS na Fase 4).
* Custo da entrada pela nota = valor do produto + frete + seguro + outras despesas − desconto + IPI + ICMS ST do item, dividido pela quantidade convertida (fator de conversão, por exemplo caixa com 10).

## Integração com a OS

| Momento | O que acontece |
| --- | --- |
| Orçamento (recepção ou análise) | Peça da retífica pode ser escolhida do cadastro: preenche descrição, unidade e preço pelo perfil do cliente e mostra o disponível. Peça sem cadastro continua permitida e aparece como "sem cadastro, não baixa estoque". Peças compatíveis com o modelo do motor da OS aparecem primeiro |
| OS `aprovada` (balcão ou link público) | Itens com peça do cadastro ficam `reservada`. A aprovação nunca é bloqueada por falta: o disponível pode ficar negativo e a peça aparece em "A comprar" |
| OS `pronta` | Itens reservados são baixados (movimento `saida_os`) com o custo médio. Falta de saldo bloqueia a passagem para pronta |
| OS `cancelada` | Reservas são liberadas |

OS de garantia segue o mesmo caminho: o valor de venda é zero, mas a peça baixa e o custo fica registrado para o índice de retrabalho.

Reservado e disponível são calculados na hora (`pecas_estoque`): reservado = soma das quantidades dos itens `reservada`; disponível = saldo − reservado.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `pecas` | codigo (interno, automático se vazio), descricao, fabricante, codigo_fabricante, aplicacao (texto), unidade, localizacao, estoque_minimo, saldo, custo_medio, ultimo_custo, preco_venda, preco_oficina, preco_frotista, ncm, cest, origem (0 a 8), cfop, csosn_cst, gtin, condicao (novo, recondicionado, usado), peso_kg, altura_cm, largura_cm, comprimento_cm, ativo | saldo, custo_medio e ultimo_custo só por função. `saldo >= 0` |
| `pecas_aplicacoes` | peca_id, modelo_motor_id | Motores compatíveis, usados para sugerir peças no orçamento |
| `estoque_movimentos` | peca_id, tipo, quantidade (com sinal), custo_unitario, saldo_apos, custo_medio_apos, os_id, os_item_id, nota_entrada_id, observacao, user_id | Só leitura para todos. Tipos: `entrada_nf`, `entrada_manual`, `ajuste`, `saida_os`, `estorno_nf`, `venda_marketplace` |
| `fornecedores` | nome, nome_fantasia, cpf_cnpj, ie, telefone, email, cidade, uf, ativo | Criado sozinho pelo CNPJ do emitente da nota. A Fase 4 usa para Contas a Pagar |
| `notas_entrada` | chave (44 dígitos, única por empresa), numero, serie, emissao, fornecedor_id, destinatario_cnpj, natureza_operacao, valores (produtos, frete, seguro, desconto, outros, IPI, ICMS ST, total), duplicatas (jsonb: número, vencimento, valor), xml, status (`conferencia`, `lancada`), lancada_em, lancada_por | As duplicatas ficam guardadas para a Fase 4 gerar as contas a pagar |
| `notas_entrada_itens` | numero_item, codigo_produto, descricao, gtin, ncm, cest, cfop, origem, unidade, quantidade, valor_unitario, valor_produto, custo_total, peca_id, fator_conversao, acao (`estoque`, `ignorar`) | Vínculo editável só com a nota em conferência |
| `pecas_fornecedor_codigos` | fornecedor_id, codigo_produto, peca_id, fator_conversao | Memoriza o vínculo: a próxima nota do mesmo fornecedor já vem ligada |
| `os_itens` (colunas novas) | peca_id, estoque_situacao (`reservada`, `baixada`), custo_unitario, estoque_baixado_em | peca_id só em peça da retífica |

## Entrada por XML de NF-e

1. `/estoque/notas`: envia o arquivo `.xml` (NF-e modelo 55, versão 4.00, até 1 MB). O servidor lê o XML, valida com Zod e chama `importar_nota_entrada`.
2. A função recusa nota repetida (mesma chave), cria ou acha o fornecedor pelo CNPJ e liga cada item à peça: pelo código memorizado do fornecedor, depois pelo GTIN.
3. `/estoque/notas/[id]`: conferência. Para cada item: escolher a peça, "criar peça a partir do item" (traz descrição, NCM, CEST, GTIN, origem e unidade), ajustar o fator de conversão ou marcar "não entra no estoque" (material de consumo, frete etc.). Aviso se o CNPJ do destinatário não for o da empresa.
4. "Lançar no estoque" (`lancar_nota_entrada`) exige todos os itens resolvidos, gera as entradas, atualiza custo médio e último custo, preenche NCM/CEST/GTIN vazios da peça e memoriza os vínculos.
5. "Estornar" (`estornar_nota_entrada`, dono ou administrador) desfaz as entradas se houver saldo e volta a nota para conferência. Nota em conferência pode ser excluída.

A verificação na SEFAZ (manifestação do destinatário, download automático) fica para a Fase 5, pela API fiscal.

## Movimentos manuais

* `entrada_manual_estoque(peca, quantidade, custo, observacao)`: compra sem nota, devolução, peça recuperada.
* `ajustar_estoque(peca, saldo_contado, motivo)`: inventário. Grava a diferença com o custo médio. Só dono e administrador.

## Marketplaces (Mercado Livre, Shopee e outros)

Pedido do Charles em 06/12/2026. A estrutura entra agora; a conexão com cada marketplace é a Fase 3b.

* `canais_venda`: provedor (`mercado_livre`, `shopee`, `amazon`, `magalu`, `outro`), nome, status (`desconectado`, `conectado`, `erro`), conta_externa_id, conta_apelido, conectado_em, ultimo_erro, estoque_reserva (quantas unidades guardar fora dos anúncios).
* `canais_venda_credenciais`: tokens OAuth cifrados pelo servidor (AES-GCM com chave só do servidor). Sem acesso para usuários; só o `service_role`.
* `pecas_anuncios`: peca_id, canal_id, anuncio_externo_id, titulo, preco, status (`rascunho`, `ativo`, `pausado`, `encerrado`, `erro`), sincronizar_estoque, estoque_publicado, precisa_sincronizar, sincronizado_em, ultimo_erro. Quando o saldo ou o reservado de uma peça muda, o banco marca `precisa_sincronizar` nos anúncios dela.
* `quantidade_para_anuncio(peca, canal)` = disponível − reserva do canal (mínimo zero). Peça reservada para OS nunca é anunciada.
* Venda no marketplace vira movimento `venda_marketplace` com o número do pedido (Fase 3b).

Fase 3b (precisa do Charles): criar o aplicativo no portal de desenvolvedores do Mercado Livre (client id e secret), conexão OAuth em `/configuracoes/canais`, publicar peça como anúncio, sincronizar estoque e preço pelo n8n a cada poucos minutos e receber pedidos pelo webhook `/api/webhooks/marketplace/[provedor]`.

## Telas

* `/estoque`: lista de peças com busca, filtros (todas, abaixo do mínimo, a comprar, inativas), saldo, reservado, disponível, custo médio e preço. Resumo: valor em estoque, peças abaixo do mínimo, peças a comprar para OS aprovadas
* `/estoque/pecas/nova` e `/estoque/pecas/[id]`: cadastro com dados fiscais, motores compatíveis, dados para marketplace, movimentos, OS que reservaram, entrada manual e ajuste
* `/estoque/notas` e `/estoque/notas/[id]`: importação e conferência de notas
* `/os/[id]`: no orçamento, escolha da peça do cadastro e situação de cada peça (reservada, baixada, falta, sem cadastro)

## Papéis

* Cadastro de peças, notas de entrada e entrada manual: dono, administrador, atendente e financeiro.
* Ajuste de inventário e estorno de nota: dono e administrador.
* Técnico e contador só consultam.

## Pronto quando

- [ ] Nota XML de compra entra no estoque com custo médio correto e memoriza o vínculo do fornecedor
- [ ] Nota repetida é recusada
- [ ] Peça da retífica é reservada na aprovação e baixa quando a OS fica pronta; peça do cliente não mexe no estoque
- [ ] Falta de saldo impede a OS de ficar pronta
- [ ] Cancelar a OS libera a reserva
- [ ] Outra empresa não enxerga peças, movimentos, notas, fornecedores nem anúncios (teste pgTAP)
