/**
 * Variáveis das mensagens rápidas (como no WhatsApp Business):
 *   {nome}          primeiro nome do contato
 *   {nome_completo} nome completo do contato
 * Sem nome conhecido, a variável some sem deixar espaço sobrando.
 */
export const QUICK_REPLY_VARS = [
  { key: "{nome}", label: "primeiro nome do contato" },
  { key: "{nome_completo}", label: "nome completo do contato" },
] as const;

export function fillQuickReply(body: string, contactName?: string | null): string {
  const full = (contactName ?? "").trim();
  const looksLikePhone = !full || !/\p{L}/u.test(full);
  const first = looksLikePhone ? "" : full.split(/\s+/)[0]!;
  return body
    .replace(/\{nome_completo\}/gi, looksLikePhone ? "" : full)
    .replace(/\{nome\}/gi, first)
    .replace(/ +([,!?.])/g, "$1")
    .replace(/,([!?.])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}
