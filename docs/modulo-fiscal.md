# Módulo: Fiscal (Fase 5)

Emissão de NFS-e (serviços) e NF-e (peças) a partir da OS, acompanhamento automático das notas na SEFAZ e no Ambiente Nacional da NFS-e, notas recebidas de fornecedores e uma área em que o **contador corrige os dados fiscais sem mexer em código**.

Regras conferidas em 23/12/2026. Onde só foi possível ler fonte secundária, está dito em "Fontes e pontos a conferir".

## Pedidos do Charles (23/12/2026)

* Tudo cadastrado conforme as normas fiscais e tributárias brasileiras.
* A empresa é do Simples Nacional, com faturamento acima de R$ 1 milhão por ano.
* O contador tem campos para corrigir.
* O sistema fica conectado ao governo para acompanhar e ajustar automaticamente o que for possível.

## Provedor: Focus NFe

O app nunca fala direto com a SEFAZ nem com a prefeitura. Fala com um provedor por uma interface (`src/lib/fiscal/tipos.ts`), como na cobrança. O primeiro adaptador é a **Focus NFe** (`src/lib/fiscal/focus.ts`).

* A Nuvem Fiscal, citada no CLAUDE.md, foi anunciada como desativada em 2026.
* A Focus publica preço (Solo: R$ 94,90 por mês, 1 CNPJ, 100 documentos, 30 dias de teste), cobre NF-e, NFS-e Nacional e notas recebidas, e já documenta os campos do Simples Nacional na NF-e.
* A PlugNotas não publica preço. Pode entrar depois como outro adaptador.

Cada empresa cola o token da própria conta. O app cadastra a empresa na Focus, envia o certificado A1, recebe os tokens de homologação e de produção e cria os avisos (webhooks) sozinho.

**Certificado A1:** o arquivo e a senha são digitados na tela, vão direto para a Focus por conexão cifrada e **não ficam guardados** no sistema. Guardamos só a validade, com aviso 30 dias antes. Guardar uma segunda cópia só aumentaria o risco.

## Regras vigentes que o módulo segue

| Regra | Efeito no sistema |
| --- | --- |
| Desde 01/11/2026, ME e EPP do Simples emitem NFS-e só pelo Emissor Nacional, também por API (Resolução CGSN 191/2026) | NFS-e sai pelo modelo nacional (`/v2/nfsen`). Não há integração com sistema de prefeitura |
| LC 116, item 14.03: recondicionamento de motores, exceto peças, que ficam sujeitas ao ICMS | Serviço vai na NFS-e; peça da retífica vai na NF-e; peça do cliente não entra em nota |
| IBS e CBS do Simples entram no DAS em 01/01/2027. Na NF-e os campos novos (NT 2026.005) já são aceitos e passam a obrigatórios em 01/03/2027. Na NFS-e de serviços em geral, a obrigação começa em 01/01/2027 | A partir de `ibs_cbs_desde` (padrão 01/01/2027) o sistema calcula e envia CST, cClassTrib e as alíquotas do Simples |
| A alíquota do Simples muda todo mês, pela receita de 12 meses (RBT12). A partir de 2027 a janela termina dois meses antes do mês da nota | O sistema calcula a alíquota efetiva sozinho a partir das receitas mensais |
| CNPJ alfanumérico em uso desde julho de 2026 | Empresa, clientes, fornecedores e chaves de acesso aceitam letras |
| Lei 12.741: tributos aproximados na nota | NFS-e leva o percentual do Simples; na NF-e o provedor calcula |

## O que é automático e o que não é

| Automático | Continua com uma pessoa |
| --- | --- |
| Situação de cada nota (aviso do provedor + conferência a cada 5 minutos) | Enquadramento, CSOSN, CFOP, código de serviço e NBS: não há serviço oficial que decida isso pela empresa |
| Notas que fornecedores emitem contra o CNPJ (a cada 6 horas), com entrada no estoque em um clique | Manifestação do destinatário: é declaração da empresa, então alguém clica |
| Alíquota efetiva do Simples do mês, com a receita das notas emitidas somada às receitas informadas | Receita dos meses anteriores ao sistema: o contador informa uma vez |
| NCM de cada peça conferido na tabela oficial; NCM extinto gera aviso | Escolher o NCM novo |
| Validade do certificado | Renovar o certificado |

**Correção do contador nunca é apagada.** Rotina automática só grava resultado de consulta (situação, validade, NCM existe ou não) e cálculo. Valor digitado à mão tem prioridade sobre o calculado e só sai quando alguém o limpa. Toda alteração fica na auditoria.

Fora do escopo: PGDAS-D, geração do DAS e mudança automática de lei. O Integra Contador, do SERPRO, exige contrato próprio.

## Regras de negócio

* Só empresa no **Simples Nacional (CRT 1)** emite nesta fase. Os outros regimes podem ser cadastrados, mas a emissão é recusada com explicação, porque exigem ICMS, PIS e COFINS calculados.
* **Faturar a OS:** OS normal `pronta` ou `entregue` gera um rascunho de NFS-e com os serviços e um de NF-e com as peças da retífica. O desconto do orçamento é dividido em proporção aos itens e a soma das notas é igual ao total aprovado. OS de garantia não fatura.
* Uma OS só tem uma nota de cada tipo valendo. Nota cancelada permite gerar outra, e nota de teste não bloqueia a de produção.
* **Rascunho e nota rejeitada** têm os dados fiscais dos itens editáveis. Descrição, quantidade e valor vêm da OS e não mudam.
* **Dado fiscal do item:** correção no rascunho → cadastro da peça → grupo fiscal da peça ou do serviço → grupo padrão.
* **Pendências** (endereço do cliente, NCM, inscrição estadual, código do município…) aparecem antes do envio, cada uma com o lugar onde corrigir. Com pendência não envia.
* Cliente que retira no balcão: operação presencial. Não contribuinte de outro estado é venda interna; contribuinte de outro estado usa CFOP iniciado em 6.
* **Homologação primeiro:** toda empresa começa em homologação (notas sem valor fiscal). Passar para produção é ação do dono ou administrador e exige certificado válido e "dados fiscais conferidos". Qualquer mudança na configuração ou nos grupos desfaz a conferência.
* **Conserto:** NF-e de entrada do motor (1.915/2.915, quando o cliente não emite nota) e de retorno (5.916/6.916, com a chave da remessa quando houver). Sem receita: CSOSN 400, atividade 90 e sem pagamento.
* **Eventos:** cancelamento (justificativa de 15 a 255 caracteres), carta de correção (NF-e, 15 a 1000) e inutilização de numeração.
* **Resposta perdida:** a nota fica `processando` e é consultada pela referência (o id da nota). Nunca é reenviada às cegas.

* **E-mail ao cliente:** a Focus envia a nota de produção ao cliente. Nota de teste não é enviada.
* **Forma de pagamento:** o rascunho da NF-e nasce como pagamento posterior e pode ser mudado na nota.
* **Numeração:** a da NFS-e fica no sistema. A da NF-e é da Focus: a tela só envia série e próximo número.

A emissão automática e o botão Faturar OS estão em `docs/modulo-faturamento.md`.

## Situações

`rascunho` → `processando` → `autorizada` → `cancelada`, ou `processando` → `rejeitada` → (corrige) → `processando`.

O webhook `POST /api/webhooks/fiscal` traz o token da empresa no cabeçalho `Authorization`. O corpo só diz **qual** nota mudou; a situação é sempre consultada no provedor.

## Tabelas

| Tabela | Conteúdo | Escrita |
| --- | --- | --- |
| `fiscal_config` | IE, IM, CNAE, regime, séries, ambiente, alíquotas manuais, conferência; e dados do sistema (certificado, sincronização) | Colunas fiscais: dono, administrador e contador. Ambiente por função. Resto só servidor |
| `fiscal_credenciais` | tokens cifrados e hash do token do webhook | Só `service_role` |
| `grupos_fiscais` | CSOSN, CFOP, PIS/COFINS, IBS/CBS, código de serviço, NBS, atividade do Simples | Dono, administrador, contador |
| `fiscal_receitas` | receita mensal informada | Dono, administrador, financeiro, contador |
| `simples_faixas` | tabela oficial dos Anexos I e III (referência, sem `tenant_id`) | Migração |
| `notas_fiscais`, `notas_fiscais_itens`, `notas_fiscais_eventos` | notas, itens e histórico | Funções; dados fiscais do rascunho por coluna |
| `fiscal_inutilizacoes` | faixas inutilizadas | Só servidor |
| `notas_recebidas` | notas emitidas contra o CNPJ | Só servidor |

Colunas novas: `clientes.indicador_ie`, `clientes.im`, `pecas.grupo_fiscal_id`, `pecas.ncm_valido`, `pecas.ncm_verificado_em`, `servicos.grupo_fiscal_id`.

## Telas

* `/fiscal`: notas emitidas, com filtro por mês e situação, e pacote `.zip` dos XMLs do mês separados por situação, com `resumo.csv`
* `/fiscal/[id]`: nota, pendências, correção dos itens, envio, PDF, XML, cancelamento, carta de correção
* `/fiscal/recebidas`: notas de fornecedores, manifestação e envio para o estoque
* `/fiscal/cadastros`: dados fiscais de peças e serviços, para o contador
* `/configuracoes/fiscal`: dados fiscais, grupos, receitas e alíquota, conexão, certificado, ambiente e inutilização
* `/os/[id]`: card Notas fiscais

## Papéis

| | Dono, administrador | Financeiro | Contador | Atendente | Técnico |
| --- | --- | --- | --- | --- | --- |
| Ver notas e baixar XML | sim | sim | sim | sim | não |
| Gerar, enviar e cancelar | sim | sim | não | não | não |
| Corrigir dados fiscais da nota | sim | sim | sim | não | não |
| Configuração e grupos | sim | não | sim | não | não |
| Conexão, certificado e ambiente | sim | não | não | não | não |

O contador deixa de ser somente leitura **apenas** nos dados fiscais, por pedido do Charles. Nas peças e nos serviços ele muda só os campos fiscais.

## Fontes e pontos a conferir

* Receita Federal, notícia de 14/08/2026 (Resolução CGSN 191/2026) e perguntas e respostas do CNPJ alfanumérico; Resolução CGSN 190/2026 no DOU (regras; as tabelas dos anexos foram lidas em fonte secundária). Documentação da Focus NFe.
* **NFS-e em 2027 (conferido em 24/12/2026):** o Ato Conjunto RFB/CGIBS 7/2026 manteve 01/01/2027 para o Simples destacar IBS e CBS na NFS-e de serviços em geral, caso do 14.03. O sistema já envia CST, cClassTrib e cIndOp a partir dessa data. Os campos próprios do Simples (`regApIBSCBSSN`, `cAtvSN`, `gTribSN`) são da release 4 da NT 009, que o cronograma oficial mostra em desenvolvimento, sem data. A Focus também não os documenta. Quando os dois publicarem, falta ligar esses campos. Não foi achada regra oficial de rejeição pela falta deles. O texto do ato foi lido em fontes secundárias, porque o site do DOU não abriu.
* **NF-e em 2027:** a obrigação do Simples passou para 01/03/2027. O sistema já envia os campos a partir de `ibs_cbs_desde`, e o contador pode mudar essa data.
* **Opção pelo regime regular do IBS e da CBS:** o sistema supõe que a empresa ficou no regime único, com IBS e CBS dentro do DAS. Quem optou pelo regime regular (prazo até 20/12/2026, segundo fonte secundária) não é atendido nesta fase. O contador confirma antes da produção.
* **Testes:** feitos com um simulador (`tests/e2e/_focus.mjs`). A conta real só pode ser testada com o token e o certificado da empresa.
* **NBS e cIndOp do item 14.03:** padrão `120013110` e `050101`, de fonte secundária. O contador confirma antes da produção.
* **Autopeças:** o padrão é CSOSN 102. Peças com ICMS-ST (CSOSN 500, CFOP 5.405) e PIS/COFINS monofásico dependem do estado e do NCM: há um grupo pronto, e a escolha por peça é do contador.
