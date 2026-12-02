/**
 * Marcadores nas mensagens (envio, agendamento, rodízio e mensagens rápidas),
 * trocados pelos dados da lead/contato na hora de enviar:
 *
 *   {{nome}}          primeiro nome da pessoa (empresa: o nome inteiro)
 *   {{nome_completo}} nome inteiro
 *   {{empresa}}       razão social / empresa (sem empresa: o nome)
 *
 * Aceita também uma chave só ({nome}), maiúsculas, acento e espaço
 * ({{ Razão Social }}). Marcador desconhecido fica como está. Sem o dado,
 * o marcador some sem deixar espaço ou vírgula sobrando. Nomes todos em
 * MAIÚSCULAS (comum em listas da Receita) saem formatados.
 */
export const QUICK_REPLY_VARS = [
  { key: "{{nome}}", label: "primeiro nome (empresa: nome inteiro)" },
  { key: "{{nome_completo}}", label: "nome completo" },
  { key: "{{empresa}}", label: "razão social / empresa" },
] as const;

export interface FillData {
  name?: string | null;
  company?: string | null;
}

const COMPANY_WORDS =
  /\b(ltda|me|epp|eireli|s\/?s|s\.?a\.?|advogados|advocacia|associados|sociedade|arquitetura|arquitetos|engenharia|cl[ií]nica|est[eé]tica|consultoria|com[eé]rcio|servi[cç]os|imobili[aá]ria|escrit[oó]rio|grupo|instituto|centro|studio|est[uú]dio|participa[cç][oõ]es|projetos|constru[cç][oõ]es)\b|&/i;

/** "Lessa e Assad Rupp Advogados" parece empresa (para {{nome}} usar o nome inteiro). */
export function looksLikeCompany(name: string): boolean {
  return COMPANY_WORDS.test(name);
}

const SMALL = new Set(["e", "de", "da", "do", "das", "dos", "di", "du", "a", "o"]);

/** "LESSA E ASSAD RUPP ADVOGADOS" → "Lessa e Assad Rupp Advogados" (só quando está tudo em maiúsculas). */
export function prettyName(name: string): string {
  const t = name.trim().replace(/\s+/g, " ");
  if (!/\p{Lu}/u.test(t) || t !== t.toUpperCase()) return t;
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())))
    .join(" ")
    .replace(/\b(Ltda|Me|Epp|Eireli|S\/s|S\.a\.?)\b/g, (m) => m.toUpperCase());
}

const TITLES = /^(dr|dra|sr|sra|srta|prof|profa|doutor|doutora|eng|arq)\.?$/i;

/** Primeiro nome, mantendo o título junto: "Dra. Fernanda Prado" → "Dra. Fernanda". */
function firstName(full: string): string {
  const parts = full.split(" ");
  return TITLES.test(parts[0]!) && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0]!;
}

const keyOf = (raw: string) =>
  raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");

/** Troca os marcadores da mensagem pelos dados da lead/contato. */
export function fillPlaceholders(body: string, data: FillData): string {
  if (!body.includes("{")) return body;
  const rawName = (data.name ?? "").trim();
  const hasName = !!rawName && /\p{L}/u.test(rawName); // nome que é só telefone não conta
  const full = hasName ? prettyName(rawName) : "";
  const company = data.company?.trim() ? prettyName(data.company) : "";
  const first = !full ? "" : looksLikeCompany(full) ? full : firstName(full);
  const values: Record<string, string> = {
    nome: first,
    primeiro_nome: first,
    nome_completo: full,
    lead: full,
    cliente: full,
    contato: full,
    empresa: company || full,
    razao_social: company || full,
    escritorio: company || full,
    companhia: company || full,
  };
  return body
    .replace(/\{\{\s*([\p{L}_ ]{2,40}?)\s*\}\}|\{([\p{L}_]{2,40})\}/gu, (all, a: string | undefined, b: string | undefined) => {
      const k = keyOf(a ?? b ?? "");
      return k in values ? values[k]! : all;
    })
    .replace(/ +([,!?.])/g, "$1")
    .replace(/,([!?.])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

/** A mensagem tem algum marcador conhecido? (para avisar na tela) */
export function hasPlaceholders(text: string): boolean {
  return /\{\{\s*(nome|primeiro nome|primeiro_nome|nome completo|nome_completo|empresa|raz[aã]o social|raz[aã]o_social|lead|cliente|contato|escrit[oó]rio|companhia)\s*\}\}|\{(nome|primeiro_nome|nome_completo|empresa|raz[aã]o_social|lead|cliente|contato)\}/i.test(text);
}

/** Compatível com o uso antigo: fillQuickReply(texto, "Nome") ou (texto, {name, company}). */
export function fillQuickReply(body: string, contact?: string | FillData | null): string {
  return fillPlaceholders(body, typeof contact === "string" || contact == null ? { name: contact ?? null } : contact);
}
