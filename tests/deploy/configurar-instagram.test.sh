#!/usr/bin/env bash
# Testa deploy/configurar-instagram.sh num .env de mentira: grava só as
# linhas INSTAGRAM_*, guarda cópia, mantém o segredo ao apertar Enter e
# não mostra o segredo na tela.
set -euo pipefail
cd "$(dirname "$0")/../.."
fail() { echo "FALHOU: $*" >&2; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
printf 'CRM_DOMAIN=crm.exemplo.com\nOUTRA=valor=com=igual\nINSTAGRAM_APP_ID=111\n' > "$T/.env"
chmod 600 "$T/.env"
run() { CONNECTA_DIR="$T" SKIP_RESTART=1 bash deploy/configurar-instagram.sh "$@"; }

out=$(printf '123456789012\nSegredoDoApp1234567890abcd\n' | run) || fail "configuração falhou"
grep -qx "INSTAGRAM_APP_ID=123456789012" "$T/.env" || fail "app id"
grep -qx "INSTAGRAM_APP_SECRET=SegredoDoApp1234567890abcd" "$T/.env" || fail "segredo"
grep -qx "OUTRA=valor=com=igual" "$T/.env" || fail "mexeu em outra variável"
grep -qx "CRM_DOMAIN=crm.exemplo.com" "$T/.env" || fail "mexeu no domínio"
[ "$(grep -c '^INSTAGRAM_APP_ID=' "$T/.env")" = 1 ] || fail "linha duplicada"
key=$(grep '^INSTAGRAM_TOKEN_KEY=' "$T/.env" | cut -d= -f2-)
[ "$(printf '%s' "$key" | base64 -d | wc -c)" = 32 ] || fail "chave não tem 32 bytes"
verify=$(grep '^INSTAGRAM_WEBHOOK_VERIFY_TOKEN=' "$T/.env" | cut -d= -f2-)
[ "${#verify}" -ge 16 ] || fail "token de verificação curto"
[[ "$out" == *"https://crm.exemplo.com/api/instagram/webhook"* ]] || fail "não mostrou a URL do webhook"
[[ "$out" == *"$verify"* ]] || fail "não mostrou o token de verificação"
[[ "$out" != *"SegredoDoApp"* ]] || fail "mostrou o segredo na tela"
ls "$T"/.env.antes-instagram-* >/dev/null 2>&1 || fail "sem cópia de segurança"
[ "$(stat -c %a "$T/.env")" = 600 ] || fail "permissão do .env mudou"

# Enter mantém o segredo, a chave e o token
printf '\n\n' | run >/dev/null || fail "rodar de novo falhou"
grep -qx "INSTAGRAM_APP_SECRET=SegredoDoApp1234567890abcd" "$T/.env" || fail "perdeu o segredo"
grep -qx "INSTAGRAM_TOKEN_KEY=$key" "$T/.env" || fail "trocou a chave (tokens dos clientes deixariam de abrir)"
grep -qx "INSTAGRAM_WEBHOOK_VERIFY_TOKEN=$verify" "$T/.env" || fail "trocou o token de verificação"

printf 'abc\n' | run >/dev/null 2>&1 && fail "aceitou id inválido"
[[ "$(run --mostrar)" == *"$verify"* ]] || fail "--mostrar"
echo "OK: configurar-instagram"
