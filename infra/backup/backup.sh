#!/usr/bin/env bash
# Backup diário do Supabase self-hosted para armazenamento externo (R2 ou B2).
# Roda na VPS via cron, por exemplo às 3h:
#   0 3 * * * /opt/retifica/backup/backup.sh >> /var/log/retifica-backup.log 2>&1
#
# Requer: docker, rclone configurado com um remote chamado "externo"
# (Cloudflare R2 ou Backblaze B2) e as variáveis em /opt/retifica/backup/.env:
#   DB_CONTAINER=supabase-db
#   STORAGE_DIR=/opt/supabase/docker/volumes/storage
#   REMOTE=externo:retifica-backups
#   RETENCAO_DIAS=30
set -euo pipefail

cd "$(dirname "$0")"
# shellcheck disable=SC1091
source ./.env

DATA=$(date +%Y-%m-%d_%H%M)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

echo "[$(date -Is)] Iniciando backup $DATA"

# 1. Banco completo (formato custom, restaurável com pg_restore)
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres -Fc --no-owner \
  > "$TMP/banco_$DATA.dump"

# 2. Arquivos do Storage (fotos das OS, XMLs, PDFs)
tar -C "$STORAGE_DIR" -czf "$TMP/storage_$DATA.tar.gz" .

# 3. Envio e verificação de integridade
rclone copy "$TMP" "$REMOTE/$DATA" --checksum
rclone check "$TMP" "$REMOTE/$DATA" --one-way

# 4. Retenção
rclone delete "$REMOTE" --min-age "${RETENCAO_DIAS}d"
rclone rmdirs "$REMOTE" --leave-root

echo "[$(date -Is)] Backup $DATA concluído"
