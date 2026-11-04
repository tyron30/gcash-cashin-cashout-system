-- =====================================================================
-- GCash Monitor - Migration 9: business logo
--
-- The owner uploads a small logo. It is stored as a tiny picture inside
-- store_settings (the app shrinks it to about 256 pixels first), so there is
-- no public file storage to set up or secure. Only logged-in, active people
-- can see it, because store_settings already has that rule.
--
-- The database re-checks everything: it must be a real PNG, JPG or WebP
-- (the first bytes of the file are checked, not just its name), and it
-- must be small. SVG pictures are refused on purpose (they can carry scripts).
--
-- Run this ONCE in the SQL Editor after migrations 1-8.
-- (Fresh projects get it through setup_all.sql.)
-- =====================================================================

alter table public.store_settings add column logo_data text;

alter table public.store_settings add constraint store_settings_logo_check
  check (
    logo_data is null
    or (
      char_length(logo_data) <= 150000
      and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'
    )
  );

-- Owner only. Pass NULL to remove the logo.
create or replace function public.set_store_logo(p_logo text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_mime  text;
  v_body  text;
  v_head  bytea;
  v_type  text;
  v_had   boolean;
begin
  perform public.assert_admin();

  select (s.logo_data is not null) into v_had from public.store_settings s where s.id;

  -- Remove the logo
  if p_logo is null or btrim(p_logo) = '' then
    update public.store_settings s set logo_data = null, updated_by = auth.uid() where s.id;
    perform public.write_audit_log('settings.logo_removed', 'store_settings', null, null,
      jsonb_build_object('had_logo', v_had), jsonb_build_object('has_logo', false));
    return;
  end if;

  if char_length(p_logo) > 150000 then
    raise exception 'The logo is too big. Use a smaller picture.';
  end if;
  if p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'The logo must be a PNG, JPG, or WebP picture.';
  end if;

  v_mime := substring(p_logo from '^data:image/([a-z]+);base64,');
  v_body := substr(p_logo, position(',' in p_logo) + 1);
  if char_length(v_body) < 16 then
    raise exception 'That does not look like a real picture.';
  end if;

  -- Check the real first bytes of the file, so a renamed file cannot sneak in.
  v_head := decode(substr(v_body, 1, 16), 'base64');
  v_type := case
    when substring(v_head from 1 for 4) = '\x89504e47'::bytea then 'png'
    when substring(v_head from 1 for 3) = '\xffd8ff'::bytea then 'jpeg'
    when substring(v_head from 1 for 4) = '\x52494646'::bytea
         and substring(v_head from 9 for 4) = '\x57454250'::bytea then 'webp'
  end;
  if v_type is distinct from v_mime then
    raise exception 'That does not look like a real picture.';
  end if;

  update public.store_settings s set logo_data = p_logo, updated_by = auth.uid() where s.id;

  -- The picture itself is NOT copied into the activity log, only its size.
  perform public.write_audit_log('settings.logo_updated', 'store_settings', null, null,
    jsonb_build_object('had_logo', v_had),
    jsonb_build_object('has_logo', true, 'type', v_type, 'characters', char_length(p_logo)));
end;
$$;

-- New functions are runnable by everyone by default: lock it down, then allow logged-in users
-- (the function itself refuses everyone except the owner).
revoke execute on function public.set_store_logo(text) from public, anon, authenticated;
grant execute on function public.set_store_logo(text) to authenticated;
