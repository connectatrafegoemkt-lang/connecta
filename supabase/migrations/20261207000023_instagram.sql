-- =====================================================================
-- Instagram Direct (API oficial da Meta, "Instagram API com login do
-- Instagram"). Cada cliente conecta a SUA conta profissional; as mensagens
-- entram pelo webhook da Meta e viram interações do tipo 'instagram'.
--
-- Isolamento:
--   - instagram_accounts: o cliente só LÊ a própria conta (RLS). Conectar,
--     atualizar e desconectar é feito pelo servidor (service_role em
--     src/server/admin/instagram.ts) com o tenant da sessão do usuário.
--   - instagram_tokens: token de acesso CIFRADO (AES-256-GCM, chave por
--     tenant via HKDF + AAD). Sem policy para usuários => ninguém lê.
--   - contacts.instagram_id/instagram_username: só o servidor grava
--     (o id vem do webhook assinado pela Meta, nunca do front).
-- =====================================================================

alter type public.interaction_type add value if not exists 'instagram';

create table public.instagram_accounts (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  ig_user_id       text not null check (ig_user_id ~ '^[0-9]{1,30}$'),
  username         text not null default '' check (length(username) <= 100),
  name             text check (name is null or length(name) <= 200),
  profile_pic      text check (profile_pic is null or length(profile_pic) <= 2000),
  status           text not null default 'conectado' check (status in ('conectado', 'erro', 'desconectado')),
  last_error       text check (last_error is null or length(last_error) <= 500),
  token_expires_at timestamptz,
  connected_by     uuid references auth.users(id) on delete set null,
  connected_at     timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, id),
  -- uma conta do Instagram pertence a um único cliente
  unique (ig_user_id)
);
-- por enquanto, uma conta do Instagram por cliente
create unique index instagram_accounts_tenant_uidx on public.instagram_accounts (tenant_id);

create table public.instagram_tokens (
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  account_id  uuid not null,
  token_enc   text not null,
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, account_id),
  foreign key (tenant_id, account_id) references public.instagram_accounts (tenant_id, id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['instagram_accounts', 'instagram_tokens'] loop
    execute format('create trigger a_enforce_tenant before insert or update on public.%I
                      for each row execute function app.enforce_tenant_id()', t);
    execute format('create trigger b_touch before update on public.%I
                      for each row execute function app.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Auditoria da conta (conectar/desconectar). O token não vai para o log.
create trigger z_audit after insert or update or delete on public.instagram_accounts
  for each row execute function app.audit_trigger();

create policy instagram_accounts_select on public.instagram_accounts for select to authenticated
  using (tenant_id = (select app.current_tenant_id()) and (select app.has_perm('whatsapp.ver')));

-- Usuário só lê a conta; token: nada.
revoke insert, update, delete on public.instagram_accounts from authenticated;
revoke all on public.instagram_tokens from authenticated;

-- ---------------------------------------------------------------------
-- Contatos do Instagram
-- ---------------------------------------------------------------------
alter table public.contacts
  add column instagram_id text check (instagram_id is null or instagram_id ~ '^[0-9]{1,30}$'),
  add column instagram_username text check (instagram_username is null or length(instagram_username) <= 100);
create unique index contacts_tenant_instagram_uidx on public.contacts (tenant_id, instagram_id) where instagram_id is not null;

-- Usuários (auth.uid() presente) não mexem no vínculo com o Instagram.
create or replace function app.guard_instagram_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new; -- servidor (service_role), a partir do webhook assinado
  end if;
  if tg_op = 'INSERT' then
    new.instagram_id := null;
    new.instagram_username := null;
  elsif new.instagram_id is distinct from old.instagram_id
     or new.instagram_username is distinct from old.instagram_username then
    raise exception 'vínculo com o Instagram é gerenciado pelo sistema' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger c_guard_instagram_cols before insert or update on public.contacts
  for each row execute function app.guard_instagram_columns();
