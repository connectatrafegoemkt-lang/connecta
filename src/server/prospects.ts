import "server-only";
import type { PlatformContext } from "./platform";
import { badRequest, fromDbError, notFound } from "./errors";
import type { ImportRow } from "@/shared/prospects";
import { findTab, parseSheetTabs, parseSheetUrl, sheetCsvUrl, sheetGidsIn, sheetHtmlViewUrl, sheetToLeads, type SheetLead } from "@/shared/sheets";
import type { ProspectInput, ProspectLogInput } from "./validation";

/**
 * Prospecção da CONNECTA. Tudo passa por funções do banco que exigem
 * administrador da plataforma (o cliente do usuário é usado, sem
 * service_role). Os dados não pertencem a nenhum cliente do CRM.
 */
export interface Prospect {
  id: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  niche: string | null;
  area: string | null;
  instagram: string | null;
  source: string | null;
  status: string;
  value_cents: number;
  notes: string | null;
  next_followup_at: string | null;
  last_contact_at: string | null;
  created_at: string;
  updated_at: string;
  activities?: number;
}
export interface ProspectActivity {
  id: string;
  type: string;
  body: string;
  created_at: string;
}

function dbError(error: { code?: string; message?: string }) {
  if (error.code === "P0002") return notFound("Lead não encontrada");
  if (error.code === "23514" || error.code === "22023") return badRequest("Dados inválidos (confira telefone e campos)");
  return fromDbError(error);
}

export async function listProspects(p: PlatformContext): Promise<Prospect[]> {
  const { data, error } = await p.supabase.rpc("platform_prospects_list");
  if (error) throw dbError(error);
  return (data ?? []) as Prospect[];
}

export async function getProspect(p: PlatformContext, id: string): Promise<Prospect & { activities: ProspectActivity[] }> {
  const { data, error } = await p.supabase.rpc("platform_prospect_get", { p_id: id });
  if (error) throw dbError(error);
  return data as Prospect & { activities: ProspectActivity[] };
}

export async function saveProspect(p: PlatformContext, id: string | null, input: ProspectInput): Promise<string> {
  const { data, error } = await p.supabase.rpc("platform_prospect_save", { p_id: id, p_data: input });
  if (error) throw dbError(error);
  return data as string;
}

export async function logProspectContact(p: PlatformContext, id: string, input: ProspectLogInput) {
  const { error } = await p.supabase.rpc("platform_prospect_log", {
    p_id: id,
    p_type: input.type,
    p_body: input.body ?? "",
    p_next_followup: input.next_followup_at ?? null,
    p_status: input.status ?? null,
  });
  if (error) throw dbError(error);
}

/** Tira um telefone errado das leads da prospecção (só a CONNECTA). Devolve quantas leads mudaram. */
export async function clearProspectPhone(p: PlatformContext, phones: string[], note: string): Promise<number> {
  const { data, error } = await p.supabase.rpc("platform_prospect_clear_phone", { p_phones: phones.slice(0, 10), p_note: note });
  if (error) throw dbError(error);
  return (data as number) ?? 0;
}

export async function deleteProspect(p: PlatformContext, id: string) {
  const { error } = await p.supabase.rpc("platform_prospect_delete", { p_id: id });
  if (error) throw dbError(error);
}

export async function importProspects(p: PlatformContext, rows: ImportRow[]): Promise<number> {
  if (rows.length === 0) throw badRequest("Nenhuma linha válida para importar");
  if (rows.length > 500) throw badRequest("Importe no máximo 500 linhas por vez");
  const { data, error } = await p.supabase.rpc("platform_prospects_import", { p_rows: rows });
  if (error) throw dbError(error);
  return data as number;
}

// ---------------------------------------------------------------------------
// Google Sheets → Prospecção
const MAX_CSV_BYTES = 3 * 1024 * 1024;
// ---------------------------------------------------------------------------

export interface SheetSource {
  id: string;
  name: string;
  sheet_id: string;
  gid: string;
  source_label: string | null;
  last_sync_at: string | null;
  last_result: string | null;
  last_ok: boolean | null;
  imported: number;
}

export async function listSheetSources(p: PlatformContext): Promise<SheetSource[]> {
  const { data, error } = await p.supabase.rpc("platform_sheet_sources_list");
  if (error) throw dbError(error);
  return (data ?? []) as SheetSource[];
}

const SHARE_MSG = 'Não consegui abrir a planilha: ela não está aberta para leitura. No Google Sheets, clique em Compartilhar → "Qualquer pessoa com o link" → Leitor.';
const OFFICE_MSG =
  "Essa planilha é um arquivo do Excel (.xlsx) aberto no Google, e o Google não deixa ler esse tipo de arquivo. No Google Sheets, vá em Arquivo → Salvar como Planilhas Google e conecte o link da planilha nova.";
const TAB_MSG = 'Não encontrei essa aba na planilha. Desconecte e conecte de novo: deixe o campo "Aba" vazio para usar a primeira aba, ou escreva o nome exato da aba.';

/**
 * Abas da planilha (gid + nome), lidas da página pública htmlview.
 * null = não deu para ler a página; `gids` = códigos citados na página
 * (ajuda quando a planilha tem uma aba só e a página não lista as abas).
 */
async function fetchSheetTabs(sheetId: string): Promise<{ tabs: { gid: string; name: string }[]; gids: string[] } | null> {
  try {
    const res = await fetch(sheetHtmlViewUrl(sheetId), { redirect: "follow", signal: AbortSignal.timeout(12_000), cache: "no-store" });
    if (!res.ok || /accounts\.google\.com/.test(res.url)) return null;
    const html = await readCapped(res, 4 * 1024 * 1024);
    return { tabs: parseSheetTabs(html), gids: sheetGidsIn(html) };
  } catch {
    return null;
  }
}

export async function addSheetSource(p: PlatformContext, input: { name: string; url: string; source?: string | null; tab?: string | null }) {
  const parsed = parseSheetUrl(input.url);
  if (!parsed) throw badRequest("Link inválido. Copie o link da planilha do Google Sheets (docs.google.com/spreadsheets/...).");
  if (parsed.officeFile) throw badRequest(OFFICE_MSG);
  let gid = parsed.gid;
  const tab = input.tab?.trim();
  if (tab && !parsed.hasGid) {
    // aba pelo nome (no celular o link não traz o código da aba)
    const page = await fetchSheetTabs(parsed.sheetId);
    const found = page ? findTab(page.tabs, tab) : null;
    if (found) gid = found.gid;
    else if (page && page.tabs.length === 0 && page.gids.length === 1) gid = page.gids[0]!; // planilha de uma aba só
    else if (page && page.tabs.length > 0)
      throw badRequest(`Não achei a aba "${tab}". Abas desta planilha: ${page.tabs.map((t) => t.name).join(", ")}.`);
    else
      throw badRequest(
        'Não consegui achar a aba pelo nome. Se for a primeira aba, deixe o campo "Aba" vazio. Para outra aba: abra a planilha no computador, clique na aba e copie o link do navegador (ele termina com #gid=...).',
      );
  }
  const { data, error } = await p.supabase.rpc("platform_sheet_source_add", {
    p_name: input.name,
    p_sheet_id: parsed.sheetId,
    p_gid: gid,
    p_source_label: input.source ?? null,
  });
  if (error) {
    if (error.code === "23505")
      throw badRequest(
        tab || parsed.hasGid
          ? "Essa aba já está conectada."
          : 'Essa planilha já está conectada. Para conectar outra aba, escreva o nome dela no campo "Aba".',
      );
    throw dbError(error);
  }
  return data as string;
}

export async function deleteSheetSource(p: PlatformContext, id: string) {
  const { error } = await p.supabase.rpc("platform_sheet_source_delete", { p_id: id });
  if (error) throw dbError(error);
}

async function readCapped(res: Response, max: number): Promise<string> {
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > max) throw new Error("Planilha grande demais (máximo 3 MB).");
  const text = await res.text();
  if (text.length > max) throw new Error("Planilha grande demais (máximo 3 MB).");
  return text;
}

/** Baixa a aba como CSV (só docs.google.com, com tempo e tamanho limitados) e explica o motivo exato se falhar. */
async function fetchSheetCsv(sheetId: string, gid: string | null): Promise<string> {
  const res = await fetch(sheetCsvUrl(sheetId, gid), { redirect: "follow", signal: AbortSignal.timeout(12_000), cache: "no-store" });
  const type = res.headers.get("content-type") ?? "";
  if (/accounts\.google\.com/.test(res.url) || res.status === 401 || res.status === 403) throw new Error(SHARE_MSG);
  if (res.status === 400) {
    // aba "0" não existe (link sem aba, planilha copiada): usa a primeira aba
    if (gid === "0") return fetchSheetCsv(sheetId, null);
    throw new Error(TAB_MSG);
  }
  if (res.status === 404)
    throw new Error("Não encontrei a planilha. Confira o link. Se for um arquivo do Excel (.xlsx), salve como Planilhas Google (Arquivo → Salvar como Planilhas Google) e conecte o link novo.");
  if (type.includes("text/html")) {
    if (gid === "0") return fetchSheetCsv(sheetId, null);
    throw new Error(`${SHARE_MSG} Se ela já estiver assim, pode ser um arquivo do Excel (.xlsx): salve como Planilhas Google (Arquivo → Salvar como Planilhas Google).`);
  }
  if (!res.ok) throw new Error(`O Google respondeu com erro ${res.status}. Tente de novo em alguns minutos.`);
  return readCapped(res, MAX_CSV_BYTES);
}

/** Lê a planilha e importa as linhas novas. Devolve quantas leads entraram. */
export async function syncSheetSource(p: PlatformContext, src: Pick<SheetSource, "id" | "sheet_id" | "gid">): Promise<{ added: number; error?: string }> {
  let error: string | undefined;
  let rows: SheetLead[] = [];
  try {
    const out = sheetToLeads(await fetchSheetCsv(src.sheet_id, src.gid));
    if (out.error) error = out.error;
    rows = out.leads.slice(0, 5000);
  } catch (e) {
    error = e instanceof Error && e.name !== "TimeoutError" ? e.message : "A planilha demorou demais para responder.";
  }
  const { data, error: dbErr } = await p.supabase.rpc("platform_sheet_sync", {
    p_id: src.id,
    p_rows: error ? [] : rows,
    p_error: error ?? null,
  });
  if (dbErr) throw dbError(dbErr);
  return { added: (data as number) ?? 0, error };
}

/** Sincroniza as planilhas que não foram lidas nos últimos `minutes` minutos. */
export async function syncDueSheets(p: PlatformContext, minutes = 5): Promise<number> {
  const sources = await listSheetSources(p);
  const limit = Date.now() - minutes * 60_000;
  const due = sources.filter((s) => !s.last_sync_at || new Date(s.last_sync_at).getTime() < limit);
  const results = await Promise.allSettled(due.map((s) => syncSheetSource(p, s)));
  return results.reduce((n, r) => n + (r.status === "fulfilled" ? r.value.added : 0), 0);
}
