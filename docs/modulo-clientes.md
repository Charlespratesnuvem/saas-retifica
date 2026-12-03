# Módulo: clientes e motores (Fase 1, aguardando validação)

O motor é cadastrado separado do cliente, porque o mesmo cliente traz vários motores ao longo do tempo e a garantia segue o motor.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `clientes` | tipo (pf, oficina_parceira, frotista_pj), nome, razao_social, cpf_cnpj, ie, email, telefone, whatsapp, endereço (CEP, logradouro, número, bairro, cidade, UF, código IBGE), tabela_preco_id, lead_id, observacoes, ativo | `unique (tenant_id, cpf_cnpj)`; `tabela_preco_id` e `lead_id` ficam vazios até a Fase 2 |
| `cliente_contatos` | cliente_id, nome, cargo, telefone, email | Para oficinas e frotistas |
| `modelos_motor` | fabricante, modelo, cilindros, combustivel, cilindrada, observacoes | Catálogo do tenant, semeado com o pacote padrão em `criar_empresa` |
| `motores` | cliente_id, modelo_motor_id, numero_serie, numero_motor, aplicacao, placa, km_atual, observacoes | Histórico de OS e garantias ligado aqui |

Todas com `tenant_id`, RLS, chaves estrangeiras compostas `(tenant_id, id)` e teste de isolamento.

## Validação

* CPF e CNPJ com dígito verificador (Zod), guardados só com números.
* Endereço por CEP no formulário.
* PF exige CPF; oficina parceira e frotista exigem CNPJ.

## Telas

* `/clientes` — busca por nome, documento ou telefone; filtro por tipo
* `/clientes/novo`, `/clientes/[id]` — abas Dados, Contatos, Motores, OS
* `/configuracoes/motores` — modelos de motor e tolerâncias

## Pronto quando

- [ ] Cadastro dos três tipos de cliente com validação de documento
- [ ] Cliente com dois motores mostra o histórico de OS de cada um
- [ ] Documento repetido no mesmo tenant bloqueado; em tenants diferentes permitido
