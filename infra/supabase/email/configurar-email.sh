#!/usr/bin/env bash
# Liga os e-mails do Supabase Auth e do app pelo Resend.
# Uso (na VPS, como root):  bash /root/configurar-email.sh
# A chave é digitada sem aparecer na tela e nunca é impressa.
set -euo pipefail

SUPA=/opt/supabase/docker
APP=/opt/retifica/app
PACOTE=/root/email-resend        # templates e override copiados para cá
REMETENTE_EMAIL="nao-responda@mail.autoprates.com.br"
REMETENTE_NOME="Gestão de Retífica"
API_PUBLICA="https://supabase.autoprates.com.br"
APP_URL="https://app.autoprates.com.br"

urlenc() { python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"; }
ok()   { printf '\033[32m✔ %s\033[0m\n' "$*"; }
erro() { printf '\033[31m✘ %s\033[0m\n' "$*"; exit 1; }

# grava VAR=valor no arquivo .env (substitui ou acrescenta)
define() {
  local arq=$1 var=$2 val=$3
  if grep -q "^${var}=" "$arq"; then
    VAL="$val" python3 - "$arq" "$var" <<'PY'
import os, sys, re
arq, var = sys.argv[1], sys.argv[2]
val = os.environ["VAL"]
linhas = open(arq, encoding="utf-8").read().split("\n")
linhas = [f"{var}={val}" if l.startswith(var + "=") else l for l in linhas]
open(arq, "w", encoding="utf-8").write("\n".join(linhas))
PY
  else
    printf '%s=%s\n' "$var" "$val" >> "$arq"
  fi
}

[ "$(id -u)" = 0 ] || erro "Rode como root."
[ -f "$SUPA/.env" ] || erro "Não achei $SUPA/.env"
[ -f "$APP/.env" ]  || erro "Não achei $APP/.env"

echo
echo "Cole a chave de API do Resend (começa com re_) e tecle Enter."
echo "Ela não aparece na tela."
read -rsp "Chave: " CHAVE; echo
CHAVE=$(printf '%s' "$CHAVE" | tr -d '[:space:]')
[[ "$CHAVE" =~ ^re_[A-Za-z0-9_]{10,}$ ]] || erro "Isso não parece uma chave do Resend (deve começar com re_). Nada foi alterado."

echo "Testando a chave no Resend..."
RESP=$(curl -s -o /tmp/resend-teste.json -w '%{http_code}' https://api.resend.com/emails \
  -H "Authorization: Bearer $CHAVE" -H 'Content-Type: application/json' \
  -d "{\"from\":\"$REMETENTE_NOME <$REMETENTE_EMAIL>\",\"to\":[\"delivered@resend.dev\"],\"subject\":\"Teste de configuração\",\"text\":\"Teste automático da VPS.\"}")
[ "$RESP" = 200 ] || { cat /tmp/resend-teste.json; echo; erro "O Resend recusou a chave ou o remetente (HTTP $RESP). Nada foi alterado."; }
ok "Chave válida e domínio mail.autoprates.com.br aceito pelo Resend"

CARIMBO=$(date +%Y%m%d-%H%M%S)
cp -a "$SUPA/.env" "$SUPA/.env.antes-resend-$CARIMBO"
cp -a "$APP/.env"  "$APP/.env.antes-resend-$CARIMBO"
ok "Cópia dos .env guardada (.env.antes-resend-$CARIMBO)"

# Modelos e override do Supabase
mkdir -p "$SUPA/volumes/mail-templates"
cp "$PACOTE"/templates/*.html "$SUPA/volumes/mail-templates/"
chmod 644 "$SUPA/volumes/mail-templates/"*.html
cp "$PACOTE/docker-compose.email.yml" "$SUPA/docker-compose.email.yml"

ATUAL=$(grep '^COMPOSE_FILE=' "$SUPA/.env" | cut -d= -f2-)
[ -n "$ATUAL" ] || ATUAL="docker-compose.yml"
case ":$ATUAL:" in *":docker-compose.email.yml:"*) ;; *) define "$SUPA/.env" COMPOSE_FILE "$ATUAL:docker-compose.email.yml" ;; esac
define "$SUPA/.env" SMTP_HOST smtp.resend.com
define "$SUPA/.env" SMTP_PORT 465
define "$SUPA/.env" SMTP_USER resend
define "$SUPA/.env" SMTP_PASS "$CHAVE"
define "$SUPA/.env" SMTP_ADMIN_EMAIL "$REMETENTE_EMAIL"
define "$SUPA/.env" SMTP_SENDER_NAME "\"$REMETENTE_NOME\""
define "$SUPA/.env" ENABLE_EMAIL_AUTOCONFIRM false
chmod 600 "$SUPA/.env"

define "$APP/.env" RESEND_API_KEY "$CHAVE"
define "$APP/.env" EMAIL_FROM "\"$REMETENTE_NOME <$REMETENTE_EMAIL>\""
chmod 600 "$APP/.env"
unset CHAVE
ok "Configuração gravada"

echo "Reiniciando o Auth do Supabase e o app..."
(cd "$SUPA" && docker compose up -d mail-templates auth >/dev/null 2>&1) || erro "Falha ao subir o Auth. Restaure com: cp $SUPA/.env.antes-resend-$CARIMBO $SUPA/.env"
(cd "$APP" && docker compose up -d >/dev/null 2>&1) || erro "Falha ao subir o app."
for i in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' supabase-auth 2>/dev/null)" = healthy ] && break; sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' supabase-auth)" = healthy ] || erro "O Auth não ficou saudável. Veja: docker logs supabase-auth"
ok "Auth e app no ar"

# ---------- Testes de ponta a ponta ----------
ANON=$(grep '^ANON_KEY=' "$SUPA/.env" | cut -d= -f2-)
SERVICE=$(grep '^SERVICE_ROLE_KEY=' "$SUPA/.env" | cut -d= -f2-)
EMAIL_TESTE="delivered+teste$(date +%s)@resend.dev"
SENHA_TESTE="Teste$(openssl rand -hex 8)9"
sleep 3

echo "Teste 1: cadastro (e-mail de confirmação)..."
R=$(curl -s -w '\n%{http_code}' "$API_PUBLICA/auth/v1/signup?redirect_to=$(urlenc "$APP_URL/auth/confirmar?next=/onboarding")" \
  -H "apikey: $ANON" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL_TESTE\",\"password\":\"$SENHA_TESTE\"}" || true)
CODIGO=$(echo "$R" | tail -1)
[ "$CODIGO" = 200 ] || { echo "$R" | head -c 400; echo; erro "Cadastro falhou ao enviar e-mail (HTTP $CODIGO). Veja: docker logs --tail 30 supabase-auth"; }
USER_ID=$(echo "$R" | head -n -1 | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get("id") or d.get("user",{}).get("id",""))')
ok "E-mail de confirmação de cadastro enviado"

echo "Teste 2: esqueci minha senha..."
echo "(aguardando 1 minuto: o Auth só permite um e-mail por endereço a cada 60 s)"
sleep 61   # o Auth só permite um e-mail por endereço a cada 60 s
CODIGO=$(curl -s -o /tmp/rec.json -w '%{http_code}' "$API_PUBLICA/auth/v1/recover?redirect_to=$(urlenc "$APP_URL/auth/confirmar?next=/redefinir-senha")" \
  -H "apikey: $ANON" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_TESTE\"}")
[ "$CODIGO" = 200 ] || { cat /tmp/rec.json; echo; erro "Recuperação de senha falhou (HTTP $CODIGO)."; }
ok "E-mail de recuperação de senha enviado"

echo "Teste 3: links abrindo no app..."
EMAIL_LINK="delivered+link$(date +%s)@resend.dev"
gerar() { # tipo email -> "hashed_token id"  (generate_link não envia e-mail)
  curl -s -X POST "$API_PUBLICA/auth/v1/admin/generate_link" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" \
    -H 'Content-Type: application/json' -d "{\"type\":\"$1\",\"email\":\"$2\",\"password\":\"$SENHA_TESTE\"}" |
    python3 -c 'import json,sys; d=json.load(sys.stdin); p=d.get("properties",{}); print((d.get("hashed_token") or p.get("hashed_token","")), (d.get("id") or d.get("user",{}).get("id","")))'
}
apagar() { [ -n "$1" ] && curl -s -o /dev/null -X DELETE "$API_PUBLICA/auth/v1/admin/users/$1" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE"; }
destino() { curl -s -o /dev/null -w '%{redirect_url}' "$APP_URL/auth/confirmar?token_hash=$1&type=$2&next=$3"; }
read -r H ID_LINK <<<"$(gerar signup "$EMAIL_LINK")"; D=$(destino "$H" email /onboarding)
apagar "${ID_LINK:-}" || true
case "$D" in *"/onboarding"*) ok "Link de confirmação leva ao app (/onboarding)";; *) erro "Link de confirmação não funcionou (foi para: $D)";; esac
read -r H _ <<<"$(gerar recovery "$EMAIL_TESTE")"; D=$(destino "$H" recovery /redefinir-senha)
case "$D" in *"/redefinir-senha"*) ok "Link de recuperação leva à tela de nova senha";; *) erro "Link de recuperação não funcionou (foi para: $D)";; esac

apagar "${USER_ID:-}" || true
ok "Usuários de teste apagados"

echo
ok "TUDO CERTO. Os e-mails do sistema estão saindo pelo Resend."
