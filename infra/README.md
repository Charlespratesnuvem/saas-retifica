# Infraestrutura na VPS Hostinger

Nada aqui foi aplicado na VPS ainda. Cada passo abaixo pede confirmação antes de rodar.

## Visão geral

| Serviço | Onde | Endereço |
| --- | --- | --- |
| Caddy (já existe) | VPS | HTTPS de todos os domínios |
| App Next.js | VPS, `infra/app` | `app.autoprates.com.br` |
| Supabase self-hosted | VPS, `/opt/supabase/docker` | `supabase.autoprates.com.br` (só a API; Studio por túnel SSH) |
| n8n, Evolution API (já existem) | VPS | sem mudança |
| Backup | Cloudflare R2 ou Backblaze B2 | diário, 30 dias |

## Passo a passo da instalação (Fase 0)

1. **DNS:** criar `app` e `supabase` como registros A para o IP da VPS.
2. **Supabase:** clonar o `docker/` oficial do Supabase em `/opt/supabase`, gerar segredos novos (JWT, ANON, SERVICE_ROLE, senha do Postgres, senha do painel) e desligar os serviços opcionais para caber na KVM 2: `analytics`, `vector`, `imgproxy`, `functions` e `supavisor` (o app conecta direto). Ajustar `SITE_URL=https://app.autoprates.com.br`, SMTP do Resend e `ENABLE_EMAIL_AUTOCONFIRM=false`.
3. **Rede:** colocar o Kong do Supabase e o app na rede Docker `web` do Caddy.
4. **Caddy:** acrescentar os blocos de `infra/caddy/retifica.caddy`.
5. **Migrações:** `npx supabase db push --db-url <conexão>` (o workflow de deploy faz isso).
6. **App:** copiar `infra/app/docker-compose.yml` para `/opt/retifica/app`, criar o `.env` a partir do `.env.example` e rodar o workflow "Deploy na VPS".
7. **Backup:** instalar `rclone`, configurar o remote `externo`, copiar `infra/backup/` para `/opt/retifica/backup` e agendar no cron. Testar uma restauração antes de considerar pronto.
8. **NocoDB:** desligar para liberar memória (confirmar antes).

## Restauração

```bash
rclone copy externo:retifica-backups/AAAA-MM-DD_HHMM ./restauro
docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists < restauro/banco_*.dump
tar -C /opt/supabase/docker/volumes/storage -xzf restauro/storage_*.tar.gz
```
