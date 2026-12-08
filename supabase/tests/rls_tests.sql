-- =====================================================================
-- GCash Monitor - database security self-test
--
-- HOW TO RUN
--   1. Create an owner login AND a staff login (see supabase/README.md).
--   2. Replace OWNER_EMAIL_HERE and STAFF_EMAIL_HERE below (2 places).
--   3. Paste the whole file into the SQL Editor and click Run.
--
-- The script ends with an intentional "error". Its text is your test
-- report, and the error cancels everything the test did, so NOTHING is
-- saved. Run it on a development/new project, not on real store data.
-- =====================================================================

-- Test helpers (temporary, vanish when the session ends)
create or replace function pg_temp.act_as(p_uid uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  set local role authenticated;
end;
$$;

-- Runs SQL as a user (NULL = logged-out visitor). Returns the error text, or NULL if it worked.
create or replace function pg_temp.try_as(p_uid uuid, p_sql text) returns text
language plpgsql as $$
declare
  v_err text;
begin
  if p_uid is null then
    set local role anon;
  else
    perform pg_temp.act_as(p_uid);
  end if;
  begin
    execute p_sql;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_err;
end;
$$;

-- How many rows can this user see? (-1 = not allowed at all)
create or replace function pg_temp.count_as(p_uid uuid, p_sql text) returns integer
language plpgsql as $$
declare
  v_n integer;
begin
  if p_uid is null then
    set local role anon;
  else
    perform pg_temp.act_as(p_uid);
  end if;
  begin
    execute 'select count(*) from (' || p_sql || ') q' into v_n;
  exception when others then
    v_n := -1;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_n;
end;
$$;

-- Returns one number from a query run as a user (NULL if it failed).
create or replace function pg_temp.num_as(p_uid uuid, p_sql text) returns numeric
language plpgsql as $$
declare
  v_n numeric;
begin
  perform pg_temp.act_as(p_uid);
  begin
    execute p_sql into v_n;
  exception when others then
    v_n := null;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_n;
end;
$$;

create or replace function pg_temp.line(p_ok boolean, p_name text, p_detail text) returns text
language sql as $$
  select format(E'%s  %s\n        %s\n',
    case when coalesce(p_ok, false) then 'PASS' else '*** FAIL' end, p_name, coalesce(p_detail, ''));
$$;

do $test$
declare
  v_admin  uuid;
  v_staff  uuid;
  v_report text := '';
  v_err    text;
  v_n      integer;
  v_role   text;
  v_amt    numeric;
  v_req    uuid := gen_random_uuid();
  v_req2   uuid := gen_random_uuid();
  v_req3   uuid := gen_random_uuid();
  v_req4   uuid := gen_random_uuid();
  v_req5   uuid := gen_random_uuid();
  v_req6   uuid;
  v_req7   uuid := gen_random_uuid();
  v_sql    text;
  v_text   text;
  v_req8   uuid;
  v_rid    uuid;
  v_m      integer;
  v_id     uuid;
  v_id500  uuid;
  v_id101  uuid;
  v_expected numeric;
  v_tx     public.transactions;
  v_tx2    public.transactions;
  v_old    public.transactions;
  v_x      public.transactions;
  v_close  public.daily_closings;
  v_before numeric;
  v_after  numeric;
  v_fails  integer;
  v_today  date := public.current_business_date();
  v_create text := 'select public.create_transaction(%L, %L, %s, %L, null, null, %L)';
begin
  select id into v_admin from auth.users where email = 'OWNER_EMAIL_HERE';
  select id into v_staff from auth.users where email = 'STAFF_EMAIL_HERE';
  if v_admin is null or v_staff is null then
    raise exception 'Edit the two email addresses at the top of the script, then run it again.';
  end if;

  update public.profiles set role = 'admin', is_active = true where id = v_admin;
  update public.profiles set role = 'staff', is_active = true where id = v_staff;

  -- ---------------- STAFF: allowed things ----------------
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '0143872590316', '1500.50', 'JU**** DE**', v_req));
  select * into v_tx from public.transactions where client_request_id = v_req;
  v_report := v_report || pg_temp.line(
    v_err is null and v_tx.reference_number = '0143 872 590316' and v_tx.amount = 1500.50
      and v_tx.business_date = v_today and v_tx.created_by = v_staff and v_tx.status = 'completed',
    '1. Staff can record a cash-out (reference leading zero kept, business date = today in Manila)',
    coalesce(v_err, format('reference=%s amount=%s date=%s', v_tx.reference_number, v_tx.amount, v_tx.business_date)));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '0143872590316', '1500.50', 'JU**** DE**', v_req));
  select count(*) into v_n from public.transactions where client_request_id = v_req;
  v_report := v_report || pg_temp.line(v_err is null and v_n = 1,
    '2. Saving the same form twice creates only ONE record', coalesce(v_err, format('%s record(s)', v_n)));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '5890214773045', '300', null, gen_random_uuid()));
  v_report := v_report || pg_temp.line(v_err is null, '3. A blank name is accepted', coalesce(v_err, 'saved'));

  -- ---------------- STAFF: rejected inputs ----------------
  foreach v_amt in array array[0, -5, 10.123, 1000000]::numeric[] loop
    v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '5555666677778', v_amt::text, null, null));
    v_report := v_report || pg_temp.line(v_err is not null, format('4. Amount %s is rejected', v_amt),
      coalesce(v_err, 'it was ACCEPTED'));
  end loop;

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '123', '100', null, null));
  v_report := v_report || pg_temp.line(v_err is not null, '5. A cash-out with a too-short reference number is rejected', coalesce(v_err, 'it was ACCEPTED'));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'transfer', '5555666677778', '100', null, null));
  v_report := v_report || pg_temp.line(v_err is not null, '6. An invalid transaction type is rejected', coalesce(v_err, 'it was ACCEPTED'));

  -- ---------------- STAFF: forbidden things ----------------
  v_err := pg_temp.try_as(v_staff, format('select public.void_transaction(%L, %L)', v_tx.id, 'trying to void it'));
  v_report := v_report || pg_temp.line(v_err is not null, '7. Staff cannot void a transaction', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('select public.update_transaction(%L, %L, 1, null, null, now(), %L)', v_tx.id, '0143 872 590316', 'sneaky edit'));
  v_report := v_report || pg_temp.line(v_err is not null, '8. Staff cannot edit a transaction', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('update public.profiles set role = %L where id = %L', 'admin', v_staff));
  select role into v_role from public.profiles where id = v_staff;
  v_report := v_report || pg_temp.line(v_err is not null and v_role = 'staff', '9. Staff cannot make themselves an admin',
    coalesce(v_err, 'it was ALLOWED') || ' (role is still ' || v_role || ')');

  v_err := pg_temp.try_as(v_staff, format('update public.profiles set is_active = true, role = %L where id = %L', 'admin', v_staff));
  v_report := v_report || pg_temp.line(v_err is not null, '10. Staff cannot change role and access together', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format(
    'insert into public.transactions (reference_number, transaction_type, amount, business_date, created_by) values (%L, %L, 10, current_date, %L)',
    '1111222233334', 'cash_in', v_staff));
  v_report := v_report || pg_temp.line(v_err is not null, '11. Staff cannot insert into the table directly', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('update public.transactions set amount = 1 where id = %L', v_tx.id));
  v_report := v_report || pg_temp.line(v_err is not null, '12. Staff cannot update a transaction directly', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('delete from public.transactions where id = %L', v_tx.id));
  v_report := v_report || pg_temp.line(v_err is not null, '13. Staff cannot delete a transaction', coalesce(v_err, 'it was ALLOWED'));

  v_n := pg_temp.count_as(v_staff, 'select * from public.audit_logs');
  v_report := v_report || pg_temp.line(v_n = 0, '14. Staff cannot read the audit log', format('rows visible: %s', v_n));

  v_err := pg_temp.try_as(v_staff, format('select public.save_daily_closing(%L, 100, 100, null, false)', v_today));
  v_report := v_report || pg_temp.line(v_err is not null, '15. Staff cannot save a daily closing', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('select public.admin_update_profile(%L, %L, true, null)', v_staff, 'admin'));
  v_report := v_report || pg_temp.line(v_err is not null, '16. Staff cannot use the staff-management function', coalesce(v_err, 'it was ALLOWED'));

  -- ---------------- LOGGED-OUT VISITOR ----------------
  v_n := pg_temp.count_as(null, 'select * from public.transactions');
  v_report := v_report || pg_temp.line(v_n = -1, '17. A logged-out visitor cannot read transactions', format('result: %s (-1 = blocked)', v_n));
  v_n := pg_temp.count_as(null, 'select * from public.profiles');
  v_report := v_report || pg_temp.line(v_n = -1, '18. A logged-out visitor cannot read profiles', format('result: %s (-1 = blocked)', v_n));
  v_err := pg_temp.try_as(null, format(v_create, 'cash_in', '5555666677778', '100', null, null));
  v_report := v_report || pg_temp.line(v_err is not null, '19. A logged-out visitor cannot record a transaction', coalesce(v_err, 'it was ALLOWED'));

  -- ---------------- OWNER: edit, void, totals ----------------
  v_err := pg_temp.try_as(v_admin, format('select public.update_transaction(%L, %L, 2000, %L, null, %L, %L)',
    v_tx.id, v_tx.reference_number, v_tx.sender_receiver_name, v_tx.transaction_timestamp, 'Typo in the amount'));
  select * into v_x from public.transactions where id = v_tx.id;
  v_report := v_report || pg_temp.line(v_err is null and v_x.amount = 2000 and v_x.updated_by = v_admin,
    '20. Owner can edit with a reason', coalesce(v_err, format('amount is now %s', v_x.amount)));

  v_err := pg_temp.try_as(v_admin, format('select public.update_transaction(%L, %L, 2500, %L, null, %L, %L)',
    v_tx.id, v_tx.reference_number, v_tx.sender_receiver_name, v_tx.transaction_timestamp, ''));
  v_report := v_report || pg_temp.line(v_err is not null, '21. Editing WITHOUT a reason is rejected', coalesce(v_err, 'it was ALLOWED'));

  select count(*) into v_n from public.audit_logs where entity_id = v_tx.id and action in ('transaction.created', 'transaction.updated');
  v_report := v_report || pg_temp.line(v_n = 2, '22. Creating and editing were both written to the audit log', format('%s entries', v_n));

  v_before := pg_temp.num_as(v_admin, format('select cash_out_total from public.daily_totals(%L, %L)', v_today, v_today));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '0000111122223', '700', null, v_req2));
  select * into v_tx2 from public.transactions where client_request_id = v_req2;

  v_after := pg_temp.num_as(v_admin, format('select cash_out_total from public.daily_totals(%L, %L)', v_today, v_today));
  v_report := v_report || pg_temp.line(v_after = v_before + 700, '23. Dashboard totals include a new cash-out',
    format('cash-out total %s -> %s', v_before, v_after));

  v_err := pg_temp.try_as(v_admin, format('select public.void_transaction(%L, %L)', v_tx2.id, ''));
  v_report := v_report || pg_temp.line(v_err is not null, '24. Voiding WITHOUT a reason is rejected', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_admin, format('select public.void_transaction(%L, %L)', v_tx2.id, 'Wrong amount entered'));
  select * into v_x from public.transactions where id = v_tx2.id;
  v_report := v_report || pg_temp.line(v_err is null and v_x.status = 'voided' and v_x.void_reason = 'Wrong amount entered',
    '25. Owner can void with a reason (record is kept)', coalesce(v_err, 'status=' || v_x.status));

  v_after := pg_temp.num_as(v_admin, format('select cash_out_total from public.daily_totals(%L, %L)', v_today, v_today));
  v_report := v_report || pg_temp.line(v_after = v_before, '26. A voided transaction is NOT counted in totals',
    format('cash-out total back to %s', v_after));

  v_err := pg_temp.try_as(v_admin, format('select public.update_transaction(%L, %L, 800, null, null, now(), %L)', v_tx2.id, '0000 111 122223', 'edit after void'));
  v_report := v_report || pg_temp.line(v_err is not null, '27. A voided transaction cannot be edited', coalesce(v_err, 'it was ALLOWED'));

  -- ---------------- VISIBILITY AND TIME ----------------
  insert into public.transactions (reference_number, transaction_type, amount, transaction_timestamp, created_by)
  values ('9999 888 777666', 'cash_in', 100, now() - interval '3 days', v_admin) returning * into v_old;

  v_n := pg_temp.count_as(v_staff, format('select * from public.transactions where id = %L', v_old.id));
  v_report := v_report || pg_temp.line(v_n = 0, '28. Staff cannot see a transaction from 3 days ago', format('rows visible: %s', v_n));
  v_n := pg_temp.count_as(v_admin, format('select * from public.transactions where id = %L', v_old.id));
  v_report := v_report || pg_temp.line(v_n = 1, '29. Owner can see it', format('rows visible: %s', v_n));

  insert into public.transactions (reference_number, transaction_type, amount, transaction_timestamp, created_by)
  values ('1000 000 000001', 'cash_in', 1, timestamptz '2026-01-01 23:30:00+08', v_admin) returning * into v_x;
  v_report := v_report || pg_temp.line(v_x.business_date = date '2026-01-01',
    '30. 11:30 pm Manila time belongs to that Manila day', format('business_date = %s', v_x.business_date));

  insert into public.transactions (reference_number, transaction_type, amount, transaction_timestamp, created_by)
  values ('1000 000 000002', 'cash_in', 1, timestamptz '2026-01-01 00:30:00+08', v_admin) returning * into v_x;
  v_report := v_report || pg_temp.line(v_x.business_date = date '2026-01-01',
    '31. 12:30 am Manila time is Jan 1 (it is still Dec 31 in UTC)', format('business_date = %s', v_x.business_date));

  -- ---------------- DAILY CLOSING ----------------
  v_err := pg_temp.try_as(v_admin, format('select public.save_daily_closing(%L, 5000, 4900, %L, true)', v_today, 'test close'));
  select * into v_close from public.daily_closings where business_date = v_today;
  v_report := v_report || pg_temp.line(v_err is null and v_close.status = 'closed' and v_close.shortage_overage = 100,
    '32. Owner can close the day (overage is calculated by the database)',
    coalesce(v_err, format('status=%s shortage_overage=%s', v_close.status, v_close.shortage_overage)));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '7777888899990', '100', null, gen_random_uuid()));
  v_report := v_report || pg_temp.line(v_err is not null and v_err ilike '%closed%', '33. A closed day blocks new transactions', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_admin, format('select public.void_transaction(%L, %L)', v_tx.id, 'void on a closed day'));
  v_report := v_report || pg_temp.line(v_err is not null and v_err ilike '%closed%', '34. A closed day blocks voiding too', coalesce(v_err, 'it was ALLOWED'));

  v_n := pg_temp.count_as(v_staff, 'select * from public.daily_closings');
  v_report := v_report || pg_temp.line(v_n = 0, '35. Staff cannot read daily closings', format('rows visible: %s', v_n));

  v_err := pg_temp.try_as(v_admin, format('select public.reopen_business_day(%L, %L)', v_today, ''));
  v_report := v_report || pg_temp.line(v_err is not null, '36. Reopening WITHOUT a reason is rejected', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_admin, format('select public.reopen_business_day(%L, %L)', v_today, 'Forgot one transaction'));
  select * into v_close from public.daily_closings where business_date = v_today;
  v_report := v_report || pg_temp.line(v_err is null and v_close.status = 'open' and v_close.reopened_by = v_admin,
    '37. Owner can reopen with a reason', coalesce(v_err, 'status=' || v_close.status));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '7777888899990', '100', null, v_req3));
  v_report := v_report || pg_temp.line(v_err is null, '38. After reopening, recording works again', coalesce(v_err, 'saved'));

  select count(*) into v_n from public.audit_logs where action in ('closing.closed', 'closing.reopened');
  v_report := v_report || pg_temp.line(v_n = 2, '39. Closing and reopening were audited', format('%s entries', v_n));

  -- ---------------- AUDIT AND DELETE PROTECTION ----------------
  v_err := pg_temp.try_as(v_admin, 'update public.audit_logs set action = ''hacked''');
  v_report := v_report || pg_temp.line(v_err is not null, '40. Even the owner cannot rewrite the audit log', coalesce(v_err, 'it was ALLOWED'));

  begin
    delete from public.audit_logs;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '41. The audit log cannot be deleted (not even by the database admin role)', coalesce(v_err, 'it was ALLOWED'));

  begin
    delete from public.transactions;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '42. Transactions cannot be deleted (not even by the database admin role)', coalesce(v_err, 'it was ALLOWED'));

  -- ---------------- ACCOUNTS ----------------
  v_err := pg_temp.try_as(v_admin, format('select public.admin_update_profile(%L, %L, null, null)', v_admin, 'staff'));
  v_report := v_report || pg_temp.line(v_err is not null, '43. The owner cannot remove their own owner access', coalesce(v_err, 'it was ALLOWED'));

  update public.profiles set is_active = false where id = v_staff;
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '4444555566667', '100', null, null));
  v_n := pg_temp.count_as(v_staff, 'select * from public.transactions');
  v_report := v_report || pg_temp.line(v_err is not null and v_n = 0, '44. A deactivated staff account can do and see nothing',
    coalesce(v_err, 'it was ALLOWED') || format(' (rows visible: %s)', v_n));
  update public.profiles set is_active = true where id = v_staff;

  v_err := pg_temp.try_as(v_admin, format('select public.admin_update_profile(%L, null, false, null)', v_staff));
  select role into v_role from public.profiles where id = v_staff and is_active = false;
  v_report := v_report || pg_temp.line(v_err is null and v_role = 'staff', '45. Owner can deactivate a staff account', coalesce(v_err, 'done'));
  update public.profiles set is_active = true where id = v_staff; -- turn staff back on for the tests below

  -- ---------------- PHASE 4 FUNCTIONS (needs migration 6) ----------------
  v_err := pg_temp.try_as(v_staff, 'select * from public.admin_list_profiles()');
  v_report := v_report || pg_temp.line(v_err is not null, '46. Staff cannot list accounts with emails', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, 'select email from public.profiles');
  v_report := v_report || pg_temp.line(v_err is not null, '47. Staff cannot read the email column', coalesce(v_err, 'it was ALLOWED'));

  v_n := pg_temp.count_as(v_staff, format('select * from public.search_transactions(%L, %L) where id = %L', v_today - 5, v_today, v_old.id));
  v_report := v_report || pg_temp.line(v_n = 0, '48. Staff search cannot reach old records', format('rows visible: %s', v_n));

  v_n := pg_temp.count_as(v_admin, format('select * from public.search_transactions(%L, %L) where id = %L', v_today - 5, v_today, v_old.id));
  v_report := v_report || pg_temp.line(v_n = 1, '49. Owner search finds the old record', format('rows visible: %s', v_n));

  v_n := pg_temp.count_as(null, format('select * from public.search_transactions(%L, %L)', v_today, v_today));
  v_report := v_report || pg_temp.line(v_n = -1, '50. A logged-out visitor cannot use search', format('result: %s (-1 = blocked)', v_n));

  -- ---------------- REFERENCE NUMBER RULE (needs migration 7) ----------------
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', null, '250', null, v_req4));
  select * into v_x from public.transactions where client_request_id = v_req4;
  v_report := v_report || pg_temp.line(v_err is null and v_x.reference_number is null and v_x.amount = 250,
    '51. A cash-in needs NO reference number (stored blank)', coalesce(v_err, format('saved, reference = %s', coalesce(v_x.reference_number, '(blank)'))));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', null, '250', null, gen_random_uuid()));
  v_report := v_report || pg_temp.line(v_err is not null, '52. A cash-out WITHOUT a reference number is rejected', coalesce(v_err, 'it was ACCEPTED'));

  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '5555666677778', '250', null, v_req5));
  select * into v_x from public.transactions where client_request_id = v_req5;
  v_report := v_report || pg_temp.line(v_err is null and v_x.reference_number = '5555 666 677778',
    '53. A cash-in can keep an OPTIONAL reference number (read from the receipt)', coalesce(v_err, format('reference = %s', coalesce(v_x.reference_number, '(blank)'))));

  begin
    insert into public.transactions (reference_number, transaction_type, amount, transaction_timestamp, created_by)
    values (null, 'cash_out', 10, now(), v_admin);
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '54. The table itself refuses a cash-out with no reference (even for the database admin role)', coalesce(v_err, 'it was ALLOWED'));

  -- ---------------- FEES / CHARGES (needs migration 8) ----------------
  v_err := pg_temp.try_as(v_staff, format('select public.save_fee_tiers(%L::jsonb)', '[{"max_amount":100,"fee_amount":10}]'));
  v_report := v_report || pg_temp.line(v_err is not null, '55. Staff cannot change the fee table', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_admin, format('select public.save_fee_tiers(%L::jsonb)', '[{"max_amount":100,"fee_amount":10},{"max_amount":500,"fee_amount":15}]'));
  select count(*) into v_n from public.fee_tiers;
  v_report := v_report || pg_temp.line(v_err is null and v_n = 2, '56. Owner can save the fee table (up to 100 -> 10, up to 500 -> 15)', coalesce(v_err, format('%s tiers saved', v_n)));

  v_n := pg_temp.count_as(v_staff, 'select * from public.fee_tiers');
  v_report := v_report || pg_temp.line(v_n = 2, '57. Staff can READ the fee table (the form shows the fee)', format('rows visible: %s', v_n));
  v_n := pg_temp.count_as(null, 'select * from public.fee_tiers');
  v_report := v_report || pg_temp.line(v_n = -1, '58. A logged-out visitor cannot read the fee table', format('result: %s (-1 = blocked)', v_n));

  v_n := 0;
  foreach v_sql in array array['insert into public.fee_tiers (max_amount, fee_amount) values (999, 1)', 'update public.fee_tiers set fee_amount = 0', 'delete from public.fee_tiers'] loop
    if pg_temp.try_as(v_staff, v_sql) is null then v_n := v_n + 1; end if;
  end loop;
  v_report := v_report || pg_temp.line(v_n = 0, '59. Staff cannot write to the fee table directly', format('%s of 3 were allowed', v_n));

  v_n := 0;
  foreach v_sql in array array['insert into public.fee_tiers (max_amount, fee_amount) values (999, 1)', 'update public.fee_tiers set fee_amount = 0', 'delete from public.fee_tiers'] loop
    if pg_temp.try_as(v_admin, v_sql) is null then v_n := v_n + 1; end if;
  end loop;
  v_report := v_report || pg_temp.line(v_n = 0, '60. Even the owner must use the approved function (no direct writes)', format('%s of 3 were allowed', v_n));

  foreach v_amt in array array[500, 100, 101, 100.50, 600, 0.01]::numeric[] loop
    v_req6 := gen_random_uuid();
    v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', null, v_amt::text, null, v_req6));
    select * into v_x from public.transactions where client_request_id = v_req6;
    v_expected := case when v_amt <= 100 then 10 when v_amt <= 500 then 15 else 0 end;
    v_report := v_report || pg_temp.line(
      v_err is null and v_x.fee_amount = v_expected and v_x.total_amount = v_amt + v_expected,
      format('61. Amount %s is charged a fee of %s (customer pays %s)', v_amt, v_expected, v_amt + v_expected),
      coalesce(v_err, format('recorded fee=%s total=%s', v_x.fee_amount, v_x.total_amount)));
    if v_amt = 500 then v_id500 := v_x.id; end if;
    if v_amt = 101 then v_id101 := v_x.id; end if;
  end loop;

  v_err := pg_temp.try_as(v_staff, format('select public.create_transaction(%L, null, 500, null, null, null, %L, 10)', 'cash_in', gen_random_uuid()));
  v_report := v_report || pg_temp.line(v_err is not null and v_err ilike '%fee%', '62. If the screen showed a different fee, the save is refused', coalesce(v_err, 'it was ACCEPTED'));

  v_err := pg_temp.try_as(v_staff, format('select public.create_transaction(%L, null, 500, null, null, null, %L, 15)', 'cash_in', v_req7));
  select * into v_x from public.transactions where client_request_id = v_req7;
  v_report := v_report || pg_temp.line(v_err is null and v_x.fee_amount = 15, '63. If the screen showed the right fee, it saves', coalesce(v_err, format('fee = %s', v_x.fee_amount)));

  begin
    update public.transactions set total_amount = 1 where id = v_id500;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '64. The "customer paid" total cannot be forged (the database calculates it)', coalesce(v_err, 'it was ALLOWED'));

  v_before := pg_temp.num_as(v_admin, format('select fee_total from public.daily_totals(%L, %L)', v_today, v_today));
  v_req6 := gen_random_uuid();
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_out', '8888999900001', '500', null, v_req6));
  v_after := pg_temp.num_as(v_admin, format('select fee_total from public.daily_totals(%L, %L)', v_today, v_today));
  v_report := v_report || pg_temp.line(v_after = v_before + 15, '65. Fees Collected goes up by exactly the fee', format('fees %s -> %s', v_before, v_after));
  select id into v_id from public.transactions where client_request_id = v_req6;
  v_err := pg_temp.try_as(v_admin, format('select public.void_transaction(%L, %L)', v_id, 'Fee test void'));
  v_after := pg_temp.num_as(v_admin, format('select fee_total from public.daily_totals(%L, %L)', v_today, v_today));
  v_report := v_report || pg_temp.line(v_after = v_before, '65. A voided transaction earns no fee', format('fees back to %s', v_after));

  select * into v_x from public.transactions where id = v_id500;
  v_err := pg_temp.try_as(v_staff, format('select public.update_transaction(%L, null, %s, null, null, %L, %L, 5)', v_id500, v_x.amount, v_x.transaction_timestamp, 'Staff tries a discount'));
  v_report := v_report || pg_temp.line(v_err is not null, '66. Staff cannot change a fee', coalesce(v_err, 'it was ALLOWED'));
  v_err := pg_temp.try_as(v_admin, format('select public.update_transaction(%L, null, %s, null, null, %L, %L, 5)', v_id500, v_x.amount, v_x.transaction_timestamp, 'Discount for a regular customer'));
  select * into v_x from public.transactions where id = v_id500;
  v_report := v_report || pg_temp.line(v_err is null and v_x.fee_amount = 5 and v_x.total_amount = v_x.amount + 5, '66. Owner can correct a fee (with a reason)', coalesce(v_err, format('fee is now %s, total %s', v_x.fee_amount, v_x.total_amount)));

  foreach v_sql in array array[
    '[{"max_amount":100,"fee_amount":10},{"max_amount":100,"fee_amount":20}]',
    '[{"max_amount":100,"fee_amount":-1}]',
    '[{"max_amount":0,"fee_amount":5}]',
    '[{"max_amount":"abc","fee_amount":5}]',
    '{"max_amount":1,"fee_amount":1}'
  ] loop
    v_err := pg_temp.try_as(v_admin, format('select public.save_fee_tiers(%L::jsonb)', v_sql));
    v_report := v_report || pg_temp.line(v_err is not null, '67. Invalid fee table is rejected: ' || v_sql, coalesce(v_err, 'it was ACCEPTED'));
  end loop;
  select count(*) into v_n from public.fee_tiers;
  v_report := v_report || pg_temp.line(v_n = 2, '67. A rejected table leaves the existing fees untouched', format('%s tiers still there', v_n));

  v_err := pg_temp.try_as(v_admin, format('select public.save_fee_tiers(%L::jsonb)', '[{"max_amount":500,"fee_amount":20}]'));
  select * into v_x from public.transactions where id = v_id101;
  v_report := v_report || pg_temp.line(v_err is null and v_x.fee_amount = 15, '68. Changing the fee table does NOT change old records (they keep the fee they were charged)', coalesce(v_err, format('old record still has fee %s', v_x.fee_amount)));
  v_req6 := gen_random_uuid();
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', null, '300', null, v_req6));
  select * into v_x from public.transactions where client_request_id = v_req6;
  v_report := v_report || pg_temp.line(v_err is null and v_x.fee_amount = 20, '68. ...but new records use the new fee', coalesce(v_err, format('new record fee = %s', v_x.fee_amount)));
  select count(*) into v_n from public.audit_logs where action = 'fee_tiers.updated';
  v_report := v_report || pg_temp.line(v_n >= 2, '68. Fee table changes were written to the audit log', format('%s entries', v_n));

  -- ---------------- BUSINESS LOGO (needs migration 9) ----------------
  v_text := 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  v_err := pg_temp.try_as(v_staff, format('select public.set_store_logo(%L)', v_text));
  v_report := v_report || pg_temp.line(v_err is not null, '69. Staff cannot change the logo', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_admin, format('select public.set_store_logo(%L)', v_text));
  select logo_data into v_sql from public.store_settings where id;
  v_report := v_report || pg_temp.line(v_err is null and v_sql = v_text, '70. Owner can save a PNG logo', coalesce(v_err, 'saved'));

  v_n := pg_temp.count_as(v_staff, 'select * from public.store_settings where logo_data is not null');
  v_report := v_report || pg_temp.line(v_n = 1, '71. Staff can SEE the logo (but not change it)', format('rows visible: %s', v_n));

  foreach v_sql in array array[
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==',
    'data:image/png;base64,AAAAAAAAAAAAAAAAAAAA',
    'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    'data:text/html;base64,PGgxPmhpPC9oMT4=',
    'hello',
    'data:image/png;base64,' || repeat('A', 150001)
  ] loop
    v_err := pg_temp.try_as(v_admin, format('select public.set_store_logo(%L)', v_sql));
    v_report := v_report || pg_temp.line(v_err is not null, '72. Rejected logo: ' || left(v_sql, 38), coalesce(v_err, 'it was ACCEPTED'));
  end loop;

  v_err := pg_temp.try_as(v_admin, 'select public.set_store_logo(null)');
  select logo_data into v_sql from public.store_settings where id;
  v_report := v_report || pg_temp.line(v_err is null and v_sql is null, '73. Owner can remove the logo', coalesce(v_err, 'removed'));

  select count(*) into v_n from public.audit_logs where action in ('settings.logo_updated', 'settings.logo_removed');
  select count(*) into v_m from public.audit_logs
   where action like 'settings.logo%' and (coalesce(new_values::text, '') like '%base64%' or coalesce(previous_values::text, '') like '%base64%');
  v_report := v_report || pg_temp.line(v_n >= 2 and v_m = 0, '74. Logo changes are in the activity log, but the picture itself is NOT copied there', format('%s entries, %s containing picture data', v_n, v_m));

  -- ---------------- CASH-IN REFERENCE FROM THE RECEIPT SCANNER (needs migration 10) ----------------
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', '123', '250', null, gen_random_uuid()));
  v_report := v_report || pg_temp.line(v_err is not null, '75. A cash-in with a reference that does not look right (too short) is rejected', coalesce(v_err, 'it was ACCEPTED'));

  v_n := pg_temp.count_as(v_staff, 'select * from public.find_duplicate_references(''5555666677778'')');
  v_report := v_report || pg_temp.line(v_n >= 1, '76. The duplicate warning also catches a reused CASH-IN receipt', format('%s earlier record(s) found', v_n));

  select * into v_x from public.transactions where client_request_id = v_req5;
  v_err := pg_temp.try_as(v_admin, format('select public.update_transaction(%L, %L, %s, null, null, %L, %L, %s)',
    v_x.id, '9999888877776', v_x.amount, v_x.transaction_timestamp, 'Fix the reference number', v_x.fee_amount));
  select * into v_x from public.transactions where id = v_x.id;
  v_report := v_report || pg_temp.line(v_err is null and v_x.reference_number = '9999 888 877776', '77. Owner can correct a cash-in reference number', coalesce(v_err, format('reference = %s', coalesce(v_x.reference_number, '(blank)'))));

  -- ---------------- RECEIPT PICTURES AS EVIDENCE (needs migration 11) ----------------
  v_text := 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  v_req8 := gen_random_uuid();
  v_err := pg_temp.try_as(v_staff, format('select public.create_transaction(%L, null, 300, null, null, null, %L, null, %L)', 'cash_in', v_req8, v_text));
  select id into v_rid from public.transactions where client_request_id = v_req8;
  select count(*), max(length(sha256)) into v_n, v_m from public.transaction_receipts where transaction_id = v_rid;
  v_report := v_report || pg_temp.line(v_err is null and v_n = 1 and v_m = 64, '78. A transaction is saved together with its receipt picture (and a fingerprint)', coalesce(v_err, format('%s picture(s), fingerprint length %s', v_n, v_m)));

  v_n := pg_temp.count_as(v_staff, format('select * from public.transaction_receipts where transaction_id = %L', v_rid));
  v_report := v_report || pg_temp.line(v_n = 1, '79. Staff can see the receipt of their own transaction', format('rows visible: %s', v_n));
  v_n := pg_temp.count_as(null, 'select * from public.transaction_receipts');
  v_report := v_report || pg_temp.line(v_n = -1, '80. A logged-out visitor cannot read receipt pictures', format('result: %s (-1 = blocked)', v_n));

  v_n := 0;
  foreach v_sql in array array[
    format('insert into public.transaction_receipts (transaction_id, image_data, content_type, sha256, size_bytes, created_by) values (%L, %L, ''image/png'', repeat(''a'', 64), 1, %L)', v_rid, v_text, v_staff),
    'update public.transaction_receipts set image_data = image_data',
    'delete from public.transaction_receipts'
  ] loop
    if pg_temp.try_as(v_staff, v_sql) is null then v_n := v_n + 1; end if;
    if pg_temp.try_as(v_admin, v_sql) is null then v_n := v_n + 1; end if;
  end loop;
  v_report := v_report || pg_temp.line(v_n = 0, '81. Nobody (staff or owner) can write to the receipts table directly', format('%s of 6 attempts were allowed', v_n));

  begin
    update public.transaction_receipts set image_data = image_data where transaction_id = v_rid;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '82. A saved receipt can never be changed (even by the database admin role)', coalesce(v_err, 'it was ALLOWED'));
  begin
    delete from public.transaction_receipts where transaction_id = v_rid;
    v_err := null;
  exception when others then
    v_err := sqlerrm;
  end;
  v_report := v_report || pg_temp.line(v_err is not null, '83. A saved receipt can never be deleted (even by the database admin role)', coalesce(v_err, 'it was ALLOWED'));

  foreach v_sql in array array[
    'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==',
    'data:image/png;base64,AAAAAAAAAAAAAAAAAAAA',
    'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    'data:text/html;base64,PGgxPmhpPC9oMT4=',
    'data:image/png;base64,' || repeat('A', 400001)
  ] loop
    v_req8 := gen_random_uuid();
    v_err := pg_temp.try_as(v_staff, format('select public.create_transaction(%L, null, 300, null, null, null, %L, null, %L)', 'cash_in', v_req8, v_sql));
    select count(*) into v_n from public.transactions where client_request_id = v_req8;
    v_report := v_report || pg_temp.line(v_err is not null and v_n = 0, '84. A bad receipt picture is refused AND the transaction is not saved: ' || left(v_sql, 30), coalesce(v_err, 'it was ACCEPTED') || format(' (%s transaction saved)', v_n));
  end loop;

  -- attach later
  v_req8 := gen_random_uuid();
  v_err := pg_temp.try_as(v_staff, format(v_create, 'cash_in', null, '120', null, v_req8));
  select id into v_id from public.transactions where client_request_id = v_req8;
  v_err := pg_temp.try_as(v_staff, format('select public.attach_receipt(%L, %L)', v_id, v_text));
  select count(*) into v_n from public.transaction_receipts where transaction_id = v_id;
  v_report := v_report || pg_temp.line(v_err is null and v_n = 1, '85. Staff can add a receipt picture to their own transaction from today', coalesce(v_err, format('%s picture(s)', v_n)));
  v_err := pg_temp.try_as(v_staff, format('select public.attach_receipt(%L, %L)', v_id, v_text));
  v_report := v_report || pg_temp.line(v_err is not null and v_err ilike '%already%', '86. A second picture cannot replace the first', coalesce(v_err, 'it was ALLOWED'));

  v_err := pg_temp.try_as(v_staff, format('select public.attach_receipt(%L, %L)', v_old.id, v_text));
  v_report := v_report || pg_temp.line(v_err is not null, '87. Staff cannot add a picture to an old transaction (or someone else''s)', coalesce(v_err, 'it was ALLOWED'));
  v_err := pg_temp.try_as(v_admin, format('select public.attach_receipt(%L, %L)', v_old.id, v_text));
  v_report := v_report || pg_temp.line(v_err is null, '88. The owner can add a picture to an older transaction', coalesce(v_err, 'added'));
  v_n := pg_temp.count_as(v_staff, format('select * from public.transaction_receipts where transaction_id = %L', v_old.id));
  v_report := v_report || pg_temp.line(v_n = 0, '89. Staff cannot see the receipt of an old transaction (same rule as the transaction)', format('rows visible: %s', v_n));

  v_err := pg_temp.try_as(v_admin, format('select public.void_transaction(%L, %L)', v_rid, 'Cancel for the receipt test'));
  v_err := pg_temp.try_as(v_admin, format('select public.attach_receipt(%L, %L)', v_rid, v_text));
  v_report := v_report || pg_temp.line(v_err is not null, '90. A cancelled transaction cannot get a new receipt picture', coalesce(v_err, 'it was ALLOWED'));

  v_n := pg_temp.count_as(v_admin, format('select * from public.search_transactions(%L, %L) where id = %L and has_receipt', v_today, v_today, v_id));
  v_report := v_report || pg_temp.line(v_n = 1, '91. The transaction list knows which records have a receipt picture', format('rows: %s', v_n));

  select count(*) into v_n from public.audit_logs where action = 'transaction.receipt_attached' and new_values::text not like '%base64%';
  v_report := v_report || pg_temp.line(v_n >= 2, '92. Adding a receipt is in the activity log (with its fingerprint, not the picture)', format('%s entries', v_n));

  -- ---------------- REPORT ----------------
  v_fails := (length(v_report) - length(replace(v_report, '*** FAIL', ''))) / length('*** FAIL');
  raise exception E'\n\nTEST REPORT - % FAILED\n(This "error" is intentional. It cancels the test data so nothing is saved.)\n\n%',
    v_fails, v_report;
end;
$test$;
