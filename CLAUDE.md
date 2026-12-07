# CLAUDE.md — Regras do projeto CONNECTA CRM

CRM multi-tenant (SaaS) da CONNECTA. Cada cliente é um **tenant** e NUNCA pode
ver, listar ou alterar dados de outro tenant.

Stack: Next.js (App Router) + TypeScript, Supabase (Postgres + RLS + Storage +
Realtime), Tailwind CSS.

## Regras de Git (obrigatórias)

1. Toda alteração é commitada e enviada (push) para o GitHub. Nada fica só local.
2. Cada etapa em branch própria (`feat/...`, `fix/...`, `chore/...`, `test/...`,
   `docs/...`), terminando com push + Pull Request para a `main`.
3. Commits pequenos, Conventional Commits em português
   (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`, `ci:`).
4. Ao fim de cada etapa: `git status` limpo, `git log --oneline -5` e link do PR.
5. Se um push falhar, corrigir e tentar de novo antes de seguir.
6. **Nunca commitar segredos.** `.env*` está no `.gitignore`; só `.env.example`
   com valores fictícios. Segredo commitado por engano → avisar imediatamente.
7. Nunca fazer merge de PR sem aprovação do dono do repositório.

## Regras de isolamento multi-tenant (prioridade máxima)

1. Toda tabela de negócio tem `tenant_id uuid NOT NULL` + índice (de preferência
   composto começando por `tenant_id`).
2. RLS **ativado** em TODAS as tabelas do schema `public`, com policies
   que filtram por `tenant_id` do usuário autenticado (`app.current_tenant_id()`).
3. O `tenant_id` vem SEMPRE da sessão/JWT no servidor. Nunca aceitar
   `tenant_id` vindo do front (body, query string, header). Validadores Zod das
   APIs usam `.strict()` e não possuem o campo `tenant_id`.
4. Nenhuma query sem filtro de tenant: todo acesso a dados passa pela camada
   única `src/server/data/` (`getTenantContext()` → repositórios), que injeta o
   tenant. É proibido usar `createClient` do Supabase fora de `src/server/`.
5. O cliente `service_role` (bypassa RLS) só pode ser usado em
   `src/server/admin/` e no worker do WhatsApp (`worker/`), sempre com
   `tenant_id` explícito obtido de fonte confiável (sessão do usuário ou sessão
   WhatsApp do próprio tenant), nunca do front nem do conteúdo de mensagens.
   No worker, todo acesso passa por `WorkerTenantRepo` (preso a um tenant).
   `whatsapp_auth_keys` guarda credenciais cifradas (AES-256-GCM, chave por
   tenant via HKDF + AAD) e não tem policy para usuários.
   Exceção única: o **Painel da CONNECTA** (`src/app/plataforma`,
   `src/server/platform.ts`, `src/server/admin/platform-admin.ts`) vê
   METADADOS de todos os clientes via `public.platform_tenants_overview()`
   (SECURITY DEFINER, exige `public.is_platform_admin()`, lista em
   `app.platform_admins`). Nunca expor contatos/conversas/dados de negócio ali.
   Prospecção da CONNECTA (leads ativas, `src/app/plataforma/prospeccao`):
   tabelas `app.prospects`/`app.prospect_activities`, fora da API e sem
   tenant (não são dados de cliente), acessadas só por funções
   `public.platform_prospect*` que exigem `is_platform_admin()`. Planilhas
   do Google Sheets (`app.prospect_sheet_sources`/`_seen`): o app só busca
   `docs.google.com/spreadsheets/d/<id>/export` e `/htmlview` (para achar a
   aba pelo nome; URLs montadas a partir do id validado, nunca a URL do usuário) e grava via `platform_sheet_sync`.
   Tráfego pago / etiquetas do WhatsApp: `contacts.ad_source/ad_at` e
   `tags.wa_label_id` só o worker grava (trigger `app.guard_worker_columns`).
   Mudanças de etiqueta feitas por pessoas viram `whatsapp_label_queue`
   (sem acesso para usuários); mudanças do worker não entram na fila.
   Investimento em anúncios (`app.tenant_ad_spend`) só pela plataforma.
   Vários números de WhatsApp: `whatsapp_sessions` tem um id por número
   (`is_primary` = o principal; limite em `tenants.whatsapp_limit`, só a
   plataforma altera). QR, fila e interações têm `session_id` com FK composta
   (tenant_id, id). O worker tem uma conexão por número e prefixa as chaves
   dos números extras com `s:<session_id>:`.
   Instagram Direct (API oficial da Meta): `src/server/admin/instagram.ts`
   usa service_role. Conectar/desconectar/enviar: tenant da sessão (contato
   lido antes com o cliente do usuário). Webhook (`/api/instagram/webhook`):
   só com assinatura `X-Hub-Signature-256` válida, tenant = dono da conta em
   `instagram_accounts.ig_user_id`. Token em `instagram_tokens` cifrado
   (AES-256-GCM, HKDF por tenant + AAD), sem policy para usuários.
   `contacts.instagram_id/_username` só o servidor grava
   (`app.guard_instagram_columns`).
   Suspensão de cliente (`tenants.suspended_at`, via
   `public.platform_set_tenant_suspended()`): `app.current_tenant_id()` devolve
   NULL para usuários do cliente suspenso, então todo RLS nega; o worker pausa
   a sessão (`worker/plan.ts`). Novas funções/policies devem depender de
   `app.current_tenant_id()` para herdar esse bloqueio.
6. Storage: bucket privado `tenant-files`, caminho `<tenant_id>/...`, policies
   comparando o primeiro segmento do caminho com o tenant do usuário.
7. Perfis por tenant (`memberships.profile`: admin, gerente, atendente,
   leitura) + `memberships.permissions` (catálogo em `app.permission_catalog()`,
   espelhado em `src/shared/permissions.ts`). Toda checagem usa
   `app.has_perm()` no banco e `requirePerm()`/`can()` no app. Setores
   (`departments`, `member_departments`) limitam a visibilidade de contatos
   via `app.can_see_department()`/`app.can_see_contact()`.
   Assistente de nicho (primeiro acesso, `src/shared/niches.ts`): o front
   envia só as RESPOSTAS; o servidor monta o modelo e chama
   `public.apply_niche_setup()` (SECURITY INVOKER, RLS e permissões do
   usuário). `tenants.niche/onboarded_at` só mudam via
   `app.mark_tenant_onboarded()`. Campos extras da ficha ficam em
   `contact_fields` (por tenant) e `contacts.custom_fields`, validados no
   servidor contra os campos do próprio tenant.
   Senha provisória: todo login criado (Painel ou Equipe) recebe
   `app_metadata.must_change_password` e o `src/proxy.ts` leva para
   `/trocar-senha` até a troca. Só o service_role altera app_metadata
   (`src/server/admin/passwords.ts`, exposto via `src/server/account.ts`).
8. Auditoria: tabela `audit_logs` com `tenant_id` e `user_id`, preenchida por
   triggers (não depende do app lembrar de registrar).
9. Testes de isolamento (`tests/isolation/`) rodam em todo PR. Qualquer nova
   tabela DEVE ser adicionada aos testes de isolamento e ao teste que verifica
   que toda tabela tem RLS + `tenant_id`.

## Checklist ao criar uma tabela nova

- [ ] `tenant_id uuid not null references tenants(id) on delete cascade`
- [ ] índice começando por `tenant_id`
- [ ] `alter table ... enable row level security;` (sem FORCE: as funções SECURITY DEFINER de contexto leem `memberships` como dono)
- [ ] policies select/insert/update/delete usando `app.current_tenant_id()`
- [ ] trigger `app.enforce_tenant_id()` (preenche/valida tenant pelo JWT)
- [ ] trigger de auditoria `app.audit_trigger()`
- [ ] adicionada em `tests/isolation/`

## Comandos

- `npm run dev` — Next.js local
- `npm run lint` / `npm run typecheck`
- `npm test` — testes unitários
- `npm run test:isolation:db` — isolamento no banco (Postgres local, veja README)
- `npm run test:isolation:api` — isolamento via APIs/UI/WhatsApp (exige Supabase + app)
- `npm run worker` — worker do WhatsApp
