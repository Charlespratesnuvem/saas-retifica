# Gestão de Retífica

SaaS multi-tenant para retíficas de motores: da captação do lead ao pós-venda. Regras do projeto em [CLAUDE.md](CLAUDE.md); plano e especificações em [docs/](docs/plano-geral.md).

## Rodando localmente

Requer Node 22 e Docker.

```bash
npm install
npx supabase start          # Postgres, Auth e API locais, já com as migrações
cp .env.example .env.local  # preencha com os valores de `npx supabase status`
npm run dev
```

## Verificações

| Comando | O que faz |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript sem emitir arquivos |
| `npm run build` | Build de produção |
| `npm run test:db` | Testes pgTAP de RLS e regras do banco (Supabase local) |
| `npm run test:db:local` | Os mesmos testes num Postgres comum, sem Docker |
| `npm run test:e2e` | Fluxo completo no navegador (app e Supabase rodando) |

O CI roda tudo isso a cada pull request.

## Deploy

Produção na VPS Hostinger em Docker. Passo a passo em [infra/README.md](infra/README.md).
