import { normalizeInstagram } from "./prospects";

/**
 * Google Sheets → Prospecção: leitura de uma planilha compartilhada por link.
 * Funções puras (testáveis): reconhecer o link, ler o CSV e converter as
 * linhas em leads.
 */

/**
 * Extrai id e aba (gid) de um link do Google Sheets. Aceita também links com
 * a conta no caminho (".../spreadsheets/u/1/d/<id>/..."). `hasGid` diz se o
 * link trazia a aba; `officeFile` indica arquivo do Excel aberto no Google
 * (rtpof=true), que o Google não exporta como CSV.
 */
export function parseSheetUrl(url: string): { sheetId: string; gid: string; hasGid: boolean; officeFile: boolean } | null {
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d{1,2}\/)?d\/([A-Za-z0-9_-]{20,100})(?:[/?#].*)?$/.exec(url.trim());
  if (!m) return null;
  const g = /[#?&]gid=([0-9]{1,15})/.exec(url)?.[1];
  return { sheetId: m[1]!, gid: g ?? "0", hasGid: g !== undefined, officeFile: /[?&]rtpof=true/.test(url) };
}

/** Página pública de visualização (lista as abas com seus gids). Montada aqui, nunca vinda do usuário. */
export function sheetHtmlViewUrl(sheetId: string): string {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(sheetId)) throw new Error("planilha inválida");
  return `https://docs.google.com/spreadsheets/d/${sheetId}/htmlview`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
function decodeHtml(t: string): string {
  return t
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z0-9#]+);/gi, (all, k) => ENTITIES[k] ?? all);
}

/**
 * Abas (gid e nome) a partir da página htmlview do Google Sheets. A página
 * muda de formato com o tempo; reconhece os botões de aba ("sheet-button-<gid>")
 * e a lista em JavaScript ({name: "...", ..., gid: "..."}).
 */
export function parseSheetTabs(html: string): { gid: string; name: string }[] {
  const out: { gid: string; name: string }[] = [];
  const seen = new Set<string>();
  const add = (gid: string, rawName: string) => {
    const name = decodeHtml(decodeJs(rawName).replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    if (!name || seen.has(gid)) return;
    seen.add(gid);
    out.push({ gid, name: name.slice(0, 100) });
  };
  const li = /id="sheet-button-(\d{1,15})"[^>]*>([\s\S]*?)<\/li>/g;
  for (let m = li.exec(html); m; m = li.exec(html)) add(m[1]!, m[2]!);
  const js = /name:\s*"((?:[^"\\]|\\.){1,200})"[^{}]{0,600}?gid:\s*"(\d{1,15})"/g;
  for (let m = js.exec(html); m; m = js.exec(html)) add(m[2]!, m[1]!);
  return out;
}

/** Decodifica escapes de string JavaScript ("\x26", "\u00e7", "\/"). */
function decodeJs(t: string): string {
  return t
    .replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(.)/g, "$1");
}

/** Todos os gids citados na página (para planilhas de uma aba só, sem lista de abas). */
export function sheetGidsIn(html: string): string[] {
  const out = new Set<string>();
  const re = /gid(?:=|\\x3d|\\u003d|":\s*"|:\s*")(\d{1,15})/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) out.add(m[1]!);
  return [...out];
}

const normTab = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** Acha a aba pelo nome (sem diferenciar maiúsculas e acentos). */
export function findTab(tabs: { gid: string; name: string }[], name: string): { gid: string; name: string } | null {
  const n = normTab(name);
  return tabs.find((t) => normTab(t.name) === n) ?? null;
}

/** URL fixa de exportação em CSV (host e caminho montados aqui, nunca vindos do usuário). */
export function sheetCsvUrl(sheetId: string, gid: string | null): string {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(sheetId) || (gid !== null && !/^[0-9]{1,15}$/.test(gid))) throw new Error("planilha inválida");
  // sem gid: o Google exporta a PRIMEIRA aba
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gid === null ? "" : `&gid=${gid}`}`;
}

/** Leitor de CSV (RFC 4180): aspas, vírgulas e quebras de linha dentro de campos. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type Field = "name" | "phone" | "email" | "company" | "city" | "niche" | "area" | "instagram" | "source" | "notes" | "address" | "cnpj" | "partners";

const HEADERS: Record<Field, string[]> = {
  name: ["nome", "name", "nome completo", "lead", "cliente", "contato", "responsavel", "advogado", "advogada", "nome fantasia", "fantasia"],
  phone: ["telefone", "whatsapp", "whats", "celular", "fone", "phone", "telefone whatsapp", "numero", "contato whatsapp", "tel"],
  email: ["email", "e mail", "mail"],
  company: ["empresa", "escritorio", "company", "razao social", "nome do escritorio", "negocio"],
  city: ["cidade", "city", "municipio", "cidade uf", "local"],
  niche: ["nicho", "segmento", "ramo", "ramo de atividade", "ramo de atividade cnae", "atividade", "atividade principal", "cnae", "cnae principal"],
  area: ["area", "area de atuacao", "atuacao", "especialidade", "area do direito"],
  instagram: ["instagram", "insta", "perfil instagram", "ig"],
  source: ["origem", "fonte", "source", "canal"],
  notes: ["observacoes", "observacao", "obs", "notas", "notes", "anotacoes", "comentarios"],
  // listas de empresas (CNPJ): viram cidade e observações da lead
  address: ["endereco", "endereco completo", "logradouro"],
  cnpj: ["cnpj"],
  partners: ["socio s", "socios", "socio", "quadro societario", "socios administradores"],
};

/** "6911701 - Serviços advocatícios" → "Serviços advocatícios" */
function stripCode(v: string): string {
  return v.replace(/^\s*\d[\d./-]*\s*[-–:]\s*/, "").trim();
}

const titleCase = (t: string) => t.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** Cidade/UF a partir de um endereço "..., JOINVILLE, SC, CEP 89201904". */
export function cityFromAddress(addr: string): string | undefined {
  const parts = addr.split(",").map((x) => x.trim()).filter(Boolean);
  const ufAt = parts.findIndex((x, i) => i > 0 && /^[A-Za-z]{2}$/.test(x));
  if (ufAt < 1) return undefined;
  const city = parts[ufAt - 1]!;
  if (!/\p{L}/u.test(city) || /\d/.test(city)) return undefined;
  return `${titleCase(city)}/${parts[ufAt]!.toUpperCase()}`.slice(0, 120);
}

/** Descobre qual coluna é qual pelo cabeçalho (1ª linha). */
export function mapHeader(header: string[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  header.forEach((h, i) => {
    const n = norm(h);
    for (const [field, names] of Object.entries(HEADERS) as [Field, string[]][]) {
      if (out[field] === undefined && names.includes(n)) out[field] = i;
    }
  });
  return out;
}

export interface SheetLead {
  key: string;
  name: string;
  area?: string;
  instagram?: string;
  phone?: string;
  email?: string;
  company?: string;
  city?: string;
  niche?: string;
  source?: string;
  notes?: string;
}

function instagramOf(v: string | undefined): string | undefined {
  try {
    return normalizeInstagram(v) ?? undefined;
  } catch {
    return undefined; // inválido: ignora o campo, a lead entra mesmo assim
  }
}

function onePhone(v: string): string | undefined {
  let d = v.replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return /^[0-9]{12,15}$/.test(d) ? d : undefined;
}

/** Telefones de uma célula ("4130353858 / 4130351833", "x; y", "x e y"). */
export function phonesOf(v: string): string[] {
  const out: string[] = [];
  for (const part of v.split(/\s*(?:[/;,|]|\se\s|\sou\s)\s*/i)) {
    const p = onePhone(part);
    if (p && !out.includes(p)) out.push(p);
  }
  if (!out.length) {
    const whole = onePhone(v);
    if (whole) out.push(whole);
  }
  return out;
}

/** "00.255.685 ROSA MIRACI" (MEI com o CNPJ no nome) → "ROSA MIRACI" */
function cleanCompanyName(v: string): string {
  return v.replace(/^\d{2}\.\d{3}\.\d{3}(?:\/\d{4}-\d{2})?\s+/, "").trim() || v;
}

/**
 * Converte a planilha em leads. A chave de cada linha (para não importar
 * duas vezes) é o telefone; sem telefone, o e-mail; sem os dois, nome+empresa.
 */
export function sheetToLeads(csv: string): { leads: SheetLead[]; error?: string; skipped: number } {
  const rows = parseCsv(csv);
  if (rows.length === 0) return { leads: [], skipped: 0, error: "A planilha está vazia." };
  const cols = mapHeader(rows[0]!);
  if (cols.name === undefined && cols.company === undefined) {
    return { leads: [], skipped: 0, error: 'Não achei a coluna "Nome" (ou "Razão Social"/"Empresa") na primeira linha da planilha.' };
  }
  const get = (r: string[], f: Field, max: number) => {
    const i = cols[f];
    const v = i === undefined ? "" : (r[i] ?? "").trim();
    return v ? v.slice(0, max) : undefined;
  };
  const leads: SheetLead[] = [];
  const keys = new Set<string>();
  let skipped = 0;
  for (const r of rows.slice(1)) {
    // sem nome (ex.: "Nome Fantasia" vazio), usa a empresa/razão social
    const companyName = get(r, "company", 200);
    const name = get(r, "name", 200) ?? (companyName ? cleanCompanyName(companyName) : undefined);
    if (!name) {
      skipped++;
      continue;
    }
    const rawPhone = get(r, "phone", 120);
    const allPhones = rawPhone ? phonesOf(rawPhone) : [];
    const phone = allPhones[0];
    const emailRaw = get(r, "email", 320)?.toLowerCase();
    const email = emailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : undefined;
    const company = get(r, "company", 200);
    const nicheRaw = get(r, "niche", 300);
    const niche = nicheRaw ? stripCode(nicheRaw).slice(0, 120) || undefined : undefined;
    const address = get(r, "address", 500);
    const city = get(r, "city", 120) ?? (address ? cityFromAddress(address) : undefined);
    const extra = [
      allPhones.length > 1 && `Outros telefones: ${allPhones.slice(1).join(", ")}`,
      get(r, "cnpj", 40) && `CNPJ: ${get(r, "cnpj", 40)}`,
      get(r, "partners", 2000) && `Sócios: ${get(r, "partners", 2000)}`,
      address && !get(r, "city", 120) && `Endereço: ${address.replace(/\s{2,}/g, " ")}`,
    ].filter(Boolean) as string[];
    const notes = [get(r, "notes", 5000), ...extra].filter(Boolean).join("\n").slice(0, 10000) || undefined;
    const key = phone ? `tel:${phone}` : email ? `email:${email}` : `nome:${norm(name)}|${norm(company ?? "")}`;
    if (keys.has(key)) {
      skipped++;
      continue;
    }
    keys.add(key);
    leads.push({
      key: key.slice(0, 300),
      name,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(company && company !== name ? { company } : {}),
      ...(city ? { city } : {}),
      ...(niche ? { niche } : {}),
      ...(get(r, "area", 120) ? { area: get(r, "area", 120) } : {}),
      ...(instagramOf(get(r, "instagram", 200)) ? { instagram: instagramOf(get(r, "instagram", 200)) } : {}),
      ...(get(r, "source", 120) ? { source: get(r, "source", 120) } : {}),
      ...(notes ? { notes } : {}),
    });
  }
  return { leads, skipped };
}
