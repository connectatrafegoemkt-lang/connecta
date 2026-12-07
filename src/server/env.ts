import "server-only";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variável de ambiente ausente: ${name}`);
  return v;
}

const optional = (name: string): string | null => process.env[name]?.trim() || null;

export const env = {
  get supabaseUrl() {
    return required("NEXT_PUBLIC_SUPABASE_URL");
  },
  get supabaseAnonKey() {
    return required("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  },
  /** Bypassa RLS. Uso restrito a src/server/admin e ao worker do WhatsApp. */
  get supabaseServiceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },
  /** Endereço público do CRM (ex.: sistema.connectatrafego.com.br). */
  get crmDomain() {
    return optional("CRM_DOMAIN");
  },
  /**
   * App da Meta para o Instagram Direct (deploy/configurar-instagram.sh).
   * Opcional: sem ele, a tela do Instagram explica o que falta configurar.
   */
  get instagram() {
    const appId = optional("INSTAGRAM_APP_ID");
    const appSecret = optional("INSTAGRAM_APP_SECRET");
    const verifyToken = optional("INSTAGRAM_WEBHOOK_VERIFY_TOKEN");
    const tokenKey = optional("INSTAGRAM_TOKEN_KEY");
    if (!appId || !appSecret || !verifyToken || !tokenKey) return null;
    return { appId, appSecret, verifyToken, tokenKey };
  },
};
