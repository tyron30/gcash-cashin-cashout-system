-- =====================================================================
-- GCash Monitor - Migration 11: receipt pictures saved as supporting evidence
--
-- When someone scans or uploads a receipt, the picture is kept with the
-- transaction so the owner can look at it later.
--
--   * Stored in its own table, linked to the transaction.
--   * Seen only by people who can already open that transaction (staff: today
--     only; owner: everything). The rule is copied from the transactions table.
--   * NEVER edited or deleted, even by the owner or the database admin role.
--   * Checked by the database: a real PNG/JPG/WebP (the file's first bytes are
--     read), small enough, and given a SHA-256 "fingerprint" so any later change
--     would be noticeable.
--   * Saved in the SAME step as the transaction: either both are saved or neither.
--
-- Run this ONCE in the SQL Editor after migrations 1-10.
-- (Fresh projects get it through setup_all.sql.)
-- =====================================================================

create table public.transaction_receipts (
  transaction_id  uuid primary key references public.transactions (id) on delete restrict,
  image_data      text not null,
  content_type    text not null,
  sha256          text not null,
  size_bytes      integer not null,
  created_by      uuid not null references public.profiles (id),
  created_at      timestamptz not null default now(),
  constraint transaction_receipts_image_check
    check (char_length(image_data) <= 400000
           and image_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$'),
  constraint transaction_receipts_hash_check check (sha256 ~ '^[0-9a-f]{64}$')
);

alter table public.transaction_receipts enable row level security;

-- Same visibility as the transaction itself (the sub-select is checked against the transactions rules).
create policy transaction_receipts_select
  on public.transaction_receipts for select to authenticated
  using (exists (select 1 from public.transactions t where t.id = transaction_receipts.transaction_id));

revoke all on public.transaction_receipts from anon, authenticated;
grant select on public.transaction_receipts to authenticated;

-- Evidence is never changed or removed.
create trigger transaction_receipts_no_change
  before update or delete on public.transaction_receipts
  for each row execute function public.prevent_modification();
create trigger transaction_receipts_no_truncate
  before truncate on public.transaction_receipts
  for each statement execute function public.prevent_modification();

-- ---------- Checks the picture (internal) ----------
create or replace function public.validate_receipt_image(p_image text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_mime text;
  v_body text;
  v_head bytea;
  v_type text;
begin
  if p_image is null or char_length(p_image) > 400000 then
    raise exception 'The receipt picture is too big. Take the photo again, or use a smaller screenshot.';
  end if;
  if p_image !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'The receipt must be a photo or screenshot (PNG, JPG, or WebP).';
  end if;

  v_mime := substring(p_image from '^data:image/([a-z]+);base64,');
  v_body := substr(p_image, position(',' in p_image) + 1);
  if char_length(v_body) < 16 then
    raise exception 'That does not look like a real picture.';
  end if;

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
  return v_type;
end;
$$;
revoke execute on function public.validate_receipt_image(text) from public, anon, authenticated;

-- ---------- Saves the picture (internal; used by create_transaction and attach_receipt) ----------
create or replace function public.store_receipt(p_transaction_id uuid, p_image text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_type  text;
  v_bytes bytea;
  v_hash  text;
begin
  v_type := public.validate_receipt_image(p_image);
  v_bytes := decode(substr(p_image, position(',' in p_image) + 1), 'base64');
  v_hash := encode(sha256(v_bytes), 'hex');

  insert into public.transaction_receipts
    (transaction_id, image_data, content_type, sha256, size_bytes, created_by)
  values
    (p_transaction_id, p_image, 'image/' || v_type, v_hash, length(v_bytes), auth.uid());

  return v_hash;
end;
$$;
revoke execute on function public.store_receipt(uuid, text) from public, anon, authenticated;

-- ---------- Add a picture to an existing transaction (once only) ----------
create or replace function public.attach_receipt(p_transaction_id uuid, p_receipt text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tx   public.transactions;
  v_hash text;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  select * into v_tx from public.transactions t where t.id = p_transaction_id for update;
  if not found then
    raise exception 'Transaction not found.';
  end if;
  if v_tx.status = 'voided' then
    raise exception 'A voided transaction cannot get a new receipt picture.';
  end if;

  -- Staff: only their own transaction, from today, on a day that is still open. The owner: any.
  if not public.is_admin() then
    if v_tx.created_by <> auth.uid() or v_tx.business_date <> public.current_business_date() then
      raise exception 'You can only add a receipt picture to your own transaction from today.' using errcode = '42501';
    end if;
    if exists (select 1 from public.daily_closings c where c.business_date = v_tx.business_date and c.status = 'closed') then
      raise exception 'Business date % is closed. Ask the owner to reopen the day first.', v_tx.business_date;
    end if;
  end if;

  if exists (select 1 from public.transaction_receipts r where r.transaction_id = p_transaction_id) then
    raise exception 'This transaction already has a receipt picture. It cannot be replaced.';
  end if;

  v_hash := public.store_receipt(p_transaction_id, p_receipt);

  perform public.write_audit_log('transaction.receipt_attached', 'transaction', p_transaction_id, null, null,
    jsonb_build_object('receipt_sha256', v_hash));
end;
$$;
revoke execute on function public.attach_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.attach_receipt(uuid, text) to authenticated;

-- ---------- create_transaction: now accepts the receipt picture ----------
drop function if exists public.create_transaction(text, text, numeric, text, text, timestamptz, uuid, numeric);

create or replace function public.create_transaction(
  p_transaction_type text,
  p_reference_number text,
  p_amount numeric,
  p_sender_receiver_name text default null,
  p_notes text default null,
  p_transaction_timestamp timestamptz default null,
  p_client_request_id uuid default null,
  p_expected_fee numeric default null,  -- the fee the screen showed; refuse if it changed
  p_receipt text default null           -- the receipt picture, saved with the transaction as evidence
)
returns public.transactions
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_row   public.transactions;
  v_ref   text := nullif(public.normalize_reference(p_reference_number), '');
  v_name  text := nullif(btrim(regexp_replace(coalesce(p_sender_receiver_name, ''), '\s+', ' ', 'g')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_ts    timestamptz;
  v_fee   numeric;
  v_hash  text;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'You are not allowed to record transactions.' using errcode = '42501';
  end if;

  -- Same form submitted twice -> return the record that already exists.
  if p_client_request_id is not null then
    select * into v_row from public.transactions t
    where t.created_by = v_uid and t.client_request_id = p_client_request_id;
    if found then
      return v_row;
    end if;
  end if;

  if p_transaction_type is null or p_transaction_type not in ('cash_in', 'cash_out') then
    raise exception 'Choose Cash In or Cash Out.';
  end if;

  perform public.validate_transaction_input(p_transaction_type, v_ref, p_amount, v_name, v_notes);

  -- A bad receipt picture stops the whole save, so a transaction is never saved half-way.
  if p_receipt is not null then
    perform public.validate_receipt_image(p_receipt);
  end if;

  -- The fee always comes from the owner's fee table (no tier = no fee).
  v_fee := coalesce(public.fee_for_amount(p_amount), 0);
  if p_expected_fee is not null and p_expected_fee <> v_fee then
    raise exception 'The fee for this amount is now % (the screen showed %). Please check the new total and save again.',
      v_fee, p_expected_fee;
  end if;

  -- Staff always get the server time. Only the owner may set another time.
  v_ts := coalesce(p_transaction_timestamp, now());
  if v_ts > now() + interval '2 minutes' then
    raise exception 'Date and time cannot be in the future.';
  end if;
  if p_transaction_timestamp is not null
     and abs(extract(epoch from (v_ts - now()))) > 120
     and not public.is_admin() then
    raise exception 'Only the owner can change the transaction date or time.' using errcode = '42501';
  end if;

  begin
    insert into public.transactions
      (reference_number, transaction_type, amount, fee_amount, sender_receiver_name, notes,
       transaction_timestamp, created_by, client_request_id)
    values
      (v_ref, p_transaction_type, p_amount, v_fee, v_name, v_notes,
       v_ts, v_uid, p_client_request_id)
    returning * into v_row;
  exception when unique_violation then
    select * into v_row from public.transactions t
    where t.created_by = v_uid and t.client_request_id = p_client_request_id;
    if found then
      return v_row;
    end if;
    raise;
  end;

  if p_receipt is not null then
    v_hash := public.store_receipt(v_row.id, p_receipt);
  end if;

  perform public.write_audit_log('transaction.created', 'transaction', v_row.id, null, null,
    jsonb_build_object(
      'reference_number', v_row.reference_number,
      'transaction_type', v_row.transaction_type,
      'amount', v_row.amount,
      'fee_amount', v_row.fee_amount,
      'business_date', v_row.business_date,
      'has_receipt', p_receipt is not null,
      'receipt_sha256', v_hash));

  return v_row;
end;
$$;

revoke execute on function public.create_transaction(text, text, numeric, text, text, timestamptz, uuid, numeric, text)
  from public, anon, authenticated;
grant execute on function public.create_transaction(text, text, numeric, text, text, timestamptz, uuid, numeric, text)
  to authenticated;

-- ---------- search_transactions: also says whether a receipt picture exists ----------
drop function if exists public.search_transactions(date, date, text, text, uuid, text, text, integer, integer);

create or replace function public.search_transactions(
  p_from date,
  p_to date,
  p_type text default null,
  p_status text default null,
  p_staff uuid default null,
  p_search text default null,
  p_sort text default 'newest',
  p_limit integer default 10,
  p_offset integer default 0
)
returns table (
  id uuid,
  reference_number text,
  transaction_type text,
  amount numeric,
  sender_receiver_name text,
  notes text,
  transaction_timestamp timestamptz,
  business_date date,
  status text,
  void_reason text,
  created_by uuid,
  staff_name text,
  created_at timestamptz,
  updated_at timestamptz,
  fee_amount numeric,
  total_amount numeric,
  has_receipt boolean
)
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_key    text := upper(regexp_replace(coalesce(v_search, ''), '[^A-Za-z0-9]', '', 'g'));
  v_like   text := lower(replace(replace(replace(coalesce(v_search, ''), '\', '\\'), '%', '\%'), '_', '\_'));
  v_limit  integer := least(greatest(coalesce(p_limit, 10), 1), 1000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Choose a valid date range.';
  end if;
  if p_to - p_from > 91 then
    raise exception 'Choose a date range of 92 days or less.';
  end if;
  if p_type is not null and p_type not in ('cash_in', 'cash_out') then
    raise exception 'Invalid transaction type.';
  end if;
  if p_status is not null and p_status not in ('completed', 'voided') then
    raise exception 'Invalid status.';
  end if;

  return query
  select t.id, t.reference_number, t.transaction_type, t.amount, t.sender_receiver_name, t.notes,
         t.transaction_timestamp, t.business_date, t.status, t.void_reason,
         t.created_by, p.full_name, t.created_at, t.updated_at,
         t.fee_amount, t.total_amount,
         exists (select 1 from public.transaction_receipts r where r.transaction_id = t.id)
  from public.transactions t
  join public.profiles p on p.id = t.created_by
  where t.business_date between p_from and p_to
    and (p_type is null or t.transaction_type = p_type)
    and (p_status is null or t.status = p_status)
    and (p_staff is null or t.created_by = p_staff)
    and (v_search is null
         or (v_key <> '' and t.reference_key like '%' || v_key || '%')
         or lower(coalesce(t.sender_receiver_name, '')) like '%' || v_like || '%')
  order by
    case when p_sort = 'oldest' then t.transaction_timestamp end asc,
    t.transaction_timestamp desc,
    t.id
  limit v_limit offset v_offset;
end;
$$;
revoke execute on function public.search_transactions(date, date, text, text, uuid, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.search_transactions(date, date, text, text, uuid, text, text, integer, integer)
  to authenticated;
