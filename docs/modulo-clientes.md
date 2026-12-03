# Módulo: clientes e motores (Fase 1a, implementado)

O motor é cadastrado separado do cliente, porque o mesmo cliente traz vários motores ao longo do tempo e a garantia segue o motor.

## Tabelas

| Tabela | Campos principais | Observação |
| --- | --- | --- |
| `clientes` | tipo (pf, oficina_parceira, frotista_pj), nome, razao_social, cpf_cnpj, ie, email, telefone, whatsapp, endereço (CEP, logradouro, número, bairro, cidade, UF, código IBGE), observacoes, ativo, busca (gerada, sem acento) | `unique (tenant_id, cpf_cnpj)`; `tabela_preco_id` e `lead_id` entram na Fase 2 |
| `cliente_contatos` | cliente_id, nome, cargo, telefone, email | Para oficinas e frotistas |
| `modelos_motor` | fabricante, modelo, cilindros, combustivel, cilindrada_cc, observacoes, ativo | Catálogo do tenant, semeado com 8 modelos em `criar_empresa`; nome único por fabricante |
| `motores` | cliente_id, modelo_motor_id ou descricao, numero_serie, numero_motor, aplicacao, placa, km_atual, observacoes, ativo | Histórico de OS e garantias ligado aqui |

Todas com `tenant_id`, RLS, chaves estrangeiras compostas `(tenant_id, id)` e teste de isolamento.

## Permissões

* Leitura: todos os papéis da empresa.
* Clientes, contatos e motores: dono, administrador e atendente cadastram e editam.
* Modelos de motor: dono, administrador e técnico.
* Nada é excluído (só contatos): clientes, motores e modelos são desativados para preservar o histórico.

## Validação

* CPF e CNPJ com dígito verificador na tela (Zod) e no banco (`documento_valido`), guardados só com números.
* Endereço preenchido pelo CEP (ViaCEP, direto do navegador).
* Placa antiga ou Mercosul, guardada sem hífen.
* Motor precisa de modelo do catálogo ou de uma descrição.
* PF exige CPF; oficina parceira e frotista exigem CNPJ.

## Telas

* `/clientes` — busca por nome, documento ou telefone; filtro por tipo
* `/clientes/novo`, `/clientes/[id]` — abas Dados, Contatos, Motores, OS
* `/configuracoes/motores` — modelos de motor e tolerâncias

## Pronto quando

- [x] Cadastro dos três tipos de cliente com validação de documento
- [ ] Cliente com dois motores mostra o histórico de OS de cada um (a aba OS é preenchida na Fase 1b)
- [x] Documento repetido no mesmo tenant bloqueado; em tenants diferentes permitido
