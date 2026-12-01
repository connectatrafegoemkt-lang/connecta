-- =====================================================================
-- Mensagens agendadas com erro: excluir e apagar número incorreto
--
-- * Antes só dava para apagar agendamento PENDENTE e futuro. Agora também
--   os que deram erro (ex.: "Este número não tem WhatsApp"), com as mesmas
--   proteções: tenant da sessão, permissão whatsapp.enviar e setor do contato.
-- * platform_prospect_clear_phone: tira o telefone errado das leads da
--   prospecção (só a CONNECTA), sem mexer nos outros campos, e anota no
--   histórico da lead.
-- =====================================================================

create policy whatsapp_outbox_delete_failed on public.whatsapp_outbox for delete to authenticated
  using (tenant_id = (select app.current_tenant_id()) and (select app.has_perm('whatsapp.enviar'))
         and app.can_see_contact(tenant_id, contact_id)
         and status = 'erro');

create or replace function public.platform_prospect_clear_phone(p_phones text[], p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  perform app.require_platform_admin();
  if p_phones is null or cardinality(p_phones) = 0 or cardinality(p_phones) > 10 then
    raise exception 'telefones inválidos' using errcode = '22023';
  end if;
  with upd as (
    update app.prospects set phone = null
     where phone = any(p_phones)
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from upd;
  insert into app.prospect_activities (prospect_id, type, body, created_by)
  select id, 'nota', left(coalesce(nullif(trim(p_note), ''), 'Número de WhatsApp incorreto removido.'), 5000), auth.uid()
    from unnest(v_ids) as id;
  return cardinality(v_ids);
end $$;
revoke all on function public.platform_prospect_clear_phone(text[], text) from public, anon;
grant execute on function public.platform_prospect_clear_phone(text[], text) to authenticated;
