#!/bin/sh
# Deploy na VPS sem SSH: roda dentro de um container docker:27-cli do Docker Manager
# da Hostinger, com /var/run/docker.sock, /tmp:/htmp, /root:/root e /opt/retifica/app montados.
# Baixa o main com a deploy key /root/.ssh/retifica_deploy, faz backup do banco,
# aplica migrações pendentes, gera a imagem e sobe o app.
set -eu
TS=$(date +%Y%m%d-%H%M)
DST=/htmp/saas-retifica-main
echo "== baixando o main em $DST"
apk add --no-cache git openssh-client curl >/dev/null
export GIT_SSH_COMMAND="ssh -i /root/.ssh/retifica_deploy -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
n=0; until rm -rf $DST && git clone -q --depth 1 -b main git@github.com:charlespratesnuvem/saas-retifica.git $DST 2>/tmp/err; do
  n=$((n+1)); [ $n -gt 120 ] && { cat /tmp/err; echo "ABORTADO: sem acesso ao GitHub"; exit 1; }
  [ $((n % 6)) = 1 ] && echo "aguardando a chave ser autorizada no GitHub... ($(tail -1 /tmp/err))"; sleep 15; done
git -C $DST log --oneline -1
echo "== backup do banco"
mkdir -p /root/backups
docker exec supabase-db pg_dump -U postgres -d postgres -Fc > /root/backups/antes-fase1-$TS.dump
ls -la /root/backups/antes-fase1-$TS.dump
OWNER=$(docker exec supabase-db psql -U postgres -d postgres -Atc "select tableowner from pg_tables where schemaname='public' and tablename='tenants'")
echo "dono das tabelas: $OWNER"
echo "== migrações"
for f in $DST/supabase/migrations/*.sql; do
  base=$(basename $f .sql); v=${base%%_*}; nm=${base#*_}
  done_=$(docker exec supabase-db psql -U postgres -d postgres -Atc "select count(*) from supabase_migrations.schema_migrations where version='$v'")
  if [ "$done_" = "1" ]; then echo "$v já aplicada"; continue; fi
  ok=0
  for role in $OWNER supabase_admin; do
    echo "aplicando $v como $role"
    if docker exec -i supabase-db psql -U $role -d postgres -v ON_ERROR_STOP=1 --single-transaction -q < $f; then ok=1; break; fi
  done
  [ $ok = 1 ] || { echo "ABORTADO na migração $v"; exit 1; }
  docker exec supabase-db psql -U postgres -d postgres -Atc "insert into supabase_migrations.schema_migrations(version,name) values ('$v','$nm')"
done
docker exec supabase-db psql -U postgres -d postgres -Atc "notify pgrst, 'reload schema'"
docker exec supabase-db psql -U postgres -d postgres -Atc "select version from supabase_migrations.schema_migrations order by 1; select count(*) as modelos from public.modelos_motor" || true
docker exec supabase-db psql -U postgres -d postgres -Atc "select id,public from storage.buckets"
echo "== build"
U=$(grep '^NEXT_PUBLIC_APP_URL=' /opt/retifica/app/.env | cut -d= -f2-)
S=$(grep '^NEXT_PUBLIC_SUPABASE_URL=' /opt/retifica/app/.env | cut -d= -f2-)
A=$(grep '^NEXT_PUBLIC_SUPABASE_ANON_KEY=' /opt/retifica/app/.env | cut -d= -f2-)
IMG=ghcr.io/charlespratesnuvem/saas-retifica
docker tag $IMG:latest $IMG:antes-$TS  # versão anterior, para voltar se precisar
docker build -q --build-arg NEXT_PUBLIC_APP_URL=$U --build-arg NEXT_PUBLIC_SUPABASE_URL=$S --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=$A -t $IMG:latest $DST
# Cifra as chaves de API das empresas (Fase 4). Gerada uma vez; se mudar, cada
# empresa precisa conectar o serviço de cobrança de novo.
if ! grep -q '^CREDENCIAIS_CHAVE=.' /opt/retifica/app/.env; then
  cp -p /opt/retifica/app/.env /root/backups/app-env-$TS
  sed -i '/^CREDENCIAIS_CHAVE=/d' /opt/retifica/app/.env
  printf '\nCREDENCIAIS_CHAVE=%s\n' "$(head -c 32 /dev/urandom | base64)" >> /opt/retifica/app/.env
  echo "CREDENCIAIS_CHAVE criada no .env do app"
fi
# Segredo JWT do Supabase, para as consultas da IA (MCP). Copiado do próprio Supabase.
if ! grep -q '^SUPABASE_JWT_SECRET=.' /opt/retifica/app/.env; then
  J=$(docker exec supabase-auth printenv GOTRUE_JWT_SECRET || true)
  if [ -n "$J" ]; then
    cp -p /opt/retifica/app/.env /root/backups/app-env-jwt-$TS
    sed -i '/^SUPABASE_JWT_SECRET=/d' /opt/retifica/app/.env
    printf '\nSUPABASE_JWT_SECRET=%s\n' "$J" >> /opt/retifica/app/.env
    echo "SUPABASE_JWT_SECRET copiado para o .env do app"
  else
    echo "AVISO: segredo JWT não encontrado; o acesso da IA fica desligado"
  fi
fi
echo "== subindo"
cd /opt/retifica/app && docker compose up -d
st=x; for i in $(seq 1 40); do st=$(docker inspect -f '{{.State.Health.Status}}' retifica-app); [ "$st" = healthy ] && break; sleep 3; done
echo "saude: $st"
for p in /login /painel /clientes /os /producao /p/os/abc; do echo "$p $(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' https://app.autoprates.com.br$p)"; done
echo FIM
