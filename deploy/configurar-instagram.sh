#!/usr/bin/env bash
# =====================================================================
# Configura o Instagram Direct (app da Meta) no CRM. Rode UMA vez na VPS:
#
#   sudo bash /opt/connecta/deploy/configurar-instagram.sh
#   sudo bash /opt/connecta/deploy/configurar-instagram.sh --mostrar   (só mostra os dados para a Meta)
#
#  - Pede o "ID do app" e a "Chave secreta do app" do Instagram (a chave é
#    digitada OCULTA; nunca cole em chat).
#  - Gera sozinho o token de verificação do webhook e a chave que cifra os
#    tokens dos clientes (se ainda não existirem).
#  - Guarda uma cópia do .env antes de mexer e só altera as linhas
#    INSTAGRAM_* do .env do CRM. Não mexe em banco nem em outros sistemas.
#  - Reinicia só o app do CRM para ler a configuração nova.
# =====================================================================
set -euo pipefail

DIR="${CONNECTA_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
ENV_FILE="$DIR/.env"
SKIP_RESTART="${SKIP_RESTART:-0}"

[ -f "$ENV_FILE" ] || { echo "Não achei $ENV_FILE (o CRM está instalado em $DIR?)." >&2; exit 1; }

get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }

set_var() { # set_var NOME VALOR  (troca a linha ou acrescenta no fim)
  local name="$1" value="$2" tmp
  tmp=$(mktemp "$ENV_FILE.XXXXXX")
  grep -vE "^$name=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$name" "$value" >> "$tmp"
  chmod --reference="$ENV_FILE" "$tmp" 2>/dev/null || chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

mostrar() {
  local domain verify
  domain=$(get CRM_DOMAIN)
  verify=$(get INSTAGRAM_WEBHOOK_VERIFY_TOKEN)
  echo
  echo "  Dados para colar no painel da Meta (developers.facebook.com):"
  echo "  ─────────────────────────────────────────────────────────────"
  echo "  URL de callback do webhook:   https://${domain:-SEU-DOMINIO}/api/instagram/webhook"
  echo "  Token de verificação:         ${verify:-(rode o script sem --mostrar)}"
  echo "  URL de redirecionamento OAuth: https://${domain:-SEU-DOMINIO}/api/instagram/callback"
  echo "  Campo do webhook a assinar:   messages"
  echo
}

if [ "${1:-}" = "--mostrar" ]; then mostrar; exit 0; fi

echo "== Instagram Direct no CONNECTA CRM =="
echo "No painel da Meta: seu app > Instagram > Configuração da API com login do Instagram."
echo

cur_id=$(get INSTAGRAM_APP_ID)
read -rp "ID do app do Instagram${cur_id:+ [$cur_id]}: " app_id
app_id="${app_id:-$cur_id}"
[[ "$app_id" =~ ^[0-9]{5,30}$ ]] || { echo "ID do app inválido (só números)." >&2; exit 1; }

cur_secret=$(get INSTAGRAM_APP_SECRET)
read -rsp "Chave secreta do app do Instagram${cur_secret:+ (Enter mantém a atual)}: " app_secret
echo
app_secret="${app_secret:-$cur_secret}"
[[ "$app_secret" =~ ^[A-Za-z0-9]{16,100}$ ]] || { echo "Chave secreta inválida." >&2; exit 1; }

verify=$(get INSTAGRAM_WEBHOOK_VERIFY_TOKEN)
[[ "$verify" =~ ^[A-Za-z0-9_-]{16,}$ ]] || verify=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32)
key=$(get INSTAGRAM_TOKEN_KEY)
if [ "$(printf '%s' "$key" | base64 -d 2>/dev/null | wc -c)" != "32" ]; then
  key=$(head -c 32 /dev/urandom | base64 | tr -d '\n')
fi

backup="$ENV_FILE.antes-instagram-$(date +%Y%m%d-%H%M%S)"
cp -p "$ENV_FILE" "$backup"
chmod 600 "$backup"

set_var INSTAGRAM_APP_ID "$app_id"
set_var INSTAGRAM_APP_SECRET "$app_secret"
set_var INSTAGRAM_WEBHOOK_VERIFY_TOKEN "$verify"
set_var INSTAGRAM_TOKEN_KEY "$key"
echo "✔ Configuração salva (cópia anterior: $backup)"

if [ "$SKIP_RESTART" != "1" ]; then
  echo "Reiniciando o app do CRM…"
  (cd "$DIR" && docker compose up -d --no-deps app >/dev/null)
  echo "✔ App reiniciado"
fi
mostrar
echo "Pronto. Depois de salvar o webhook na Meta, entre no CRM > Instagram > Conectar Instagram."
