#!/bin/sh
# Roda os testes ponta a ponta das Fases 1 a 5, do quadro, do app dos operadores e do assistente contra a produção e apaga os dados de teste.
# Roda na VPS dentro de um container docker:27-cli (mesmas montagens do deploy-vps.sh).
# Uso: sh e2e-producao.sh <branch>
set -u
BR=${1:-main}
DST=/htmp/saas-retifica-e2e
apk add --no-cache git openssh-client >/dev/null
export GIT_SSH_COMMAND="ssh -i /root/.ssh/retifica_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
rm -rf $DST && git clone -q --depth 1 -b "$BR" git@github.com:charlespratesnuvem/saas-retifica.git $DST || exit 1
git -C $DST log --oneline -1
KEY=$(grep '^SUPABASE_SERVICE_ROLE_KEY=' /opt/retifica/app/.env | cut -d= -f2-)
DESDE=$(date -u '+%Y-%m-%d %H:%M:%S+00')
docker run --rm --ipc=host -v /tmp/saas-retifica-e2e:/repo \
  -e E2E_BASE_URL=https://app.autoprates.com.br \
  -e E2E_SUPABASE_URL=https://supabase.autoprates.com.br \
  -e E2E_SERVICE_ROLE_KEY="$KEY" \
  mcr.microsoft.com/playwright:v1.63.0-noble sh -c '
    mkdir -p /w && cd /w && npm init -y >/dev/null && npm i -s playwright@1.63.0 fflate @modelcontextprotocol/client@2.6.0 >/dev/null 2>&1 && cp -r /repo/tests . &&
    r=0; for f in fase1a fase1b fase1c fase1d fase2 fase3 fase4 fase5 fase5b quadro operador assistente acesso-ia; do echo "=== $f"; node tests/e2e/$f.e2e.mjs || { echo "FALHOU: $f"; r=1; }; done; exit $r'
RES=$?
echo "== limpando dados de teste criados desde $DESDE"
docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -v desde="'$DESDE'" < $DST/scripts/limpar-teste-producao.sql
echo "RESULTADO: $RES"
