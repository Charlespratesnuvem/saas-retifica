# Módulo: App dos operadores

**Situação: programado, em revisão. Desenho aprovado pelo Charles em 25/12/2026. Publicar depende de novo sim.**

O operador lança pelo celular o que está fazendo, com ou sem internet. É uma página instalável do próprio sistema (PWA), em `/operador`, sem loja de aplicativos. Desenho: https://claude.ai/artifact/DvPdKzm7hEGBcRxduJMtkE

## O que o operador vê

* **Fazendo agora:** o que ele começou. Botões "Terminei" (medida final e foto opcionais) e "Falta peça".
* **Na fila:** OS em Lavação, Usinagem, Conferência (e Desmontagem ou Montagem, se ligadas) que ninguém começou. Botão "Começar".
* **Esperando peça:** botão "Peça chegou".
* **Terminadas hoje.**

Não mostra cliente, preço, nota nem pagamento. O Diagnóstico não entra: é feito na tela de Análise Dimensional e Diagnóstico.

## Regras

* "Terminei" passa a OS para a próxima etapa ligada, que fica na fila sem operador. Na Conferência, a OS fica pronta, com as mesmas consequências do quadro (baixa de estoque, faturamento).
* O tempo da etapa conta de "Comecei" até "Terminei", na hora em que o operador tocou, não na hora do envio. O aparelho manda há quantos segundos o lançamento foi feito, então relógio errado não atrapalha.
* Cada lançamento tem um identificador criado no aparelho. Enviar de novo não repete.
* Se a OS mudou enquanto o aparelho estava sem internet, o lançamento **não é aplicado nem apagado**: fica como "conferir", com o motivo. O cartão ganha a etiqueta "Conferir" e a OS mostra o que o operador lançou, até alguém marcar "Conferido".
* A fila do aparelho pertence ao usuário e à empresa. Se outra pessoa entrar no mesmo aparelho, os lançamentos de quem saiu continuam guardados e não são enviados em nome de outro.

## Banco (`20261226000001_app_operador.sql`)

| Onde | Mudança |
| --- | --- |
| `os_etapas` | `comecada_em`: quando o operador começou de fato. Vazio = na fila |
| `os_lancamentos` (nova) | `id` (do aparelho), `os_id`, `user_id`, `tipo` (`comecou`, `terminou`, `falta_peca`, `peca_chegou`), `etapa`, `feito_em`, `recebido_em`, `medida`, `nota`, `situacao` (`aplicado`, `conferir`, `conferido`), `motivo` |

Funções: `pecas_do_operador()`, `registrar_lancamento(...)`, `conferir_lancamento(id)`. `assumir_etapa` também marca `comecada_em`. RLS por empresa, escrita só por função.

## Rotas

* `GET /api/operador`: a lista. `POST /api/operador/lancamentos`: um lançamento. `POST /api/operador/fotos`: a foto de um lançamento.
* São rotas, e não Server Actions, porque a fila pode ser enviada por uma versão antiga do app: o formato delas precisa continuar aceito.

## Sem internet

* `public/operador-sw.js` guarda a página e os arquivos dela, só no caminho `/operador`. O resto do sistema não passa por ele.
* Lista e fila ficam no IndexedDB do aparelho. A foto é comprimida antes de guardar.
* O envio acontece ao abrir o app, ao voltar a internet e a cada 20 segundos com o app aberto. Com o app fechado, só ao abrir de novo.

## Depois

Medida por componente e comparação com a especificação (parte 4 do quadro), conversa com a IA e aviso por WhatsApp.
