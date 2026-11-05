-- Run AFTER supabase-accounting-daily.sql. Safe to rerun.
begin;
alter table public.accounting_closed_days add column if not exists reopened_until timestamptz;
alter table public.accounting_closed_days add column if not exists reopen_reason text;

create table if not exists public.accounting_audit (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id),
  actor_id uuid not null,
  actor_email text,
  date date not null,
  previous_date date,
  action text not null check (action in ('INSERT','UPDATE','DELETE','REOPEN','CLOSE')),
  reason text,
  before_data jsonb,
  after_data jsonb,
  changed_at timestamptz not null default clock_timestamp()
);
alter table public.accounting_audit enable row level security;
revoke all on public.accounting_audit from public,anon,authenticated;
grant select on public.accounting_audit to authenticated;
drop policy if exists accounting_audit_owner on public.accounting_audit;
create policy accounting_audit_owner on public.accounting_audit for select to authenticated
  using ((select auth.uid())=owner_id);
create index if not exists accounting_audit_owner_date on public.accounting_audit(owner_id,date,id desc);
create index if not exists accounting_audit_owner_previous_date on public.accounting_audit(owner_id,previous_date,id desc);

-- A temporary reopening overrides the normal closed-day rule until Bangkok midnight.
create or replace function public.accounting_day_is_closed(p_owner uuid,p_date date)
returns boolean language sql volatile set search_path='' as $$
  select case
    when exists(select 1 from public.accounting_closed_days where owner_id=p_owner and date=p_date
      and reopened_until>pg_catalog.clock_timestamp()) then false
    else p_date < (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date
      or exists(select 1 from public.accounting_closed_days where owner_id=p_owner and date=p_date)
  end;
$$;
revoke all on function public.accounting_day_is_closed(uuid,date) from public;
grant execute on function public.accounting_day_is_closed(uuid,date) to authenticated;

-- Day state can only be changed by these authenticated, owner-scoped RPCs.
-- They share the same transaction lock as entry writes.
drop trigger if exists accounting_guard_day on public.accounting_closed_days;
revoke all on public.accounting_closed_days from public,anon;
revoke insert,update,delete on public.accounting_closed_days from authenticated;
create or replace function public.accounting_reopen_day(p_date date,p_reason text)
returns public.accounting_closed_days language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  result public.accounting_closed_days%rowtype;
  previous public.accounting_closed_days%rowtype;
  expiry timestamptz;
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_date is null or p_date < date '1900-01-01' or p_date > (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date then
    raise exception 'Invalid reopening date';
  end if;
  if p_reason is null or char_length(btrim(p_reason))<3 or char_length(btrim(p_reason))>500 then
    raise exception 'Reason must contain 3 to 500 characters';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,97));
  if not public.accounting_day_is_closed(actor,p_date) then raise exception 'Day is already open'; end if;
  select * into previous from public.accounting_closed_days where owner_id=actor and date=p_date;
  expiry := (((pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date+1)::timestamp at time zone 'Asia/Bangkok');
  insert into public.accounting_closed_days(owner_id,date,reopened_until,reopen_reason)
    values(actor,p_date,expiry,btrim(p_reason))
    on conflict(owner_id,date) do update set reopened_until=excluded.reopened_until,reopen_reason=excluded.reopen_reason
    returning * into result;
  insert into public.accounting_audit(owner_id,actor_id,actor_email,date,action,reason,before_data,after_data)
    values(actor,actor,auth.jwt()->>'email',p_date,'REOPEN',btrim(p_reason),to_jsonb(previous),to_jsonb(result));
  return result;
end;
$$;
create or replace function public.accounting_close_day(p_date date)
returns public.accounting_closed_days language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  result public.accounting_closed_days%rowtype;
  previous public.accounting_closed_days%rowtype;
begin
  if actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_date is null or p_date < date '1900-01-01' or p_date > (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date then
    raise exception 'Invalid closing date';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text,97));
  if public.accounting_day_is_closed(actor,p_date) then raise exception 'Day is already closed'; end if;
  select * into previous from public.accounting_closed_days where owner_id=actor and date=p_date;
  insert into public.accounting_closed_days(owner_id,date,closed_at,reopened_until,reopen_reason)
    values(actor,p_date,pg_catalog.clock_timestamp(),null,null)
    on conflict(owner_id,date) do update set closed_at=excluded.closed_at,reopened_until=null,reopen_reason=null
    returning * into result;
  insert into public.accounting_audit(owner_id,actor_id,actor_email,date,action,reason,before_data,after_data)
    values(actor,actor,auth.jwt()->>'email',p_date,'CLOSE',previous.reopen_reason,to_jsonb(previous),to_jsonb(result));
  return result;
end;
$$;
revoke all on function public.accounting_reopen_day(date,text) from public,anon;
revoke all on function public.accounting_close_day(date) from public,anon;
grant execute on function public.accounting_reopen_day(date,text) to authenticated;
grant execute on function public.accounting_close_day(date) to authenticated;

create or replace function public.accounting_guard_day()
returns trigger language plpgsql set search_path='' as $$
declare
  entry_owner uuid;
  entry_date date;
  deposit public.accounting_entries%rowtype;
begin
  if TG_OP='DELETE' then entry_owner:=OLD.owner_id; entry_date:=OLD.date;
  else entry_owner:=NEW.owner_id; entry_date:=NEW.date; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(entry_owner::text,97));
  if public.accounting_day_is_closed(entry_owner,entry_date) then raise exception 'Day is closed'; end if;
  if TG_OP='UPDATE' then
    if public.accounting_day_is_closed(OLD.owner_id,OLD.date) then raise exception 'Original day is closed'; end if;
    if (NEW.cents,NEW.date,NEW.kind) is distinct from (OLD.cents,OLD.date,OLD.kind)
      and exists(select 1 from public.accounting_entries where owner_id=OLD.owner_id and deposit_id=OLD.id) then
      raise exception 'Cannot change a redeemed deposit';
    end if;
  end if;
  if TG_OP='DELETE' then return OLD; end if;
  if NEW.deposit_id is not null then
    select * into deposit from public.accounting_entries where owner_id=NEW.owner_id and id=NEW.deposit_id for update;
    if not found or deposit.kind<>'deposit' or deposit.date>NEW.date or deposit.cents>NEW.cents then
      raise exception 'Invalid deposit or service total';
    end if;
  end if;
  return NEW;
end;
$$;

-- Entry snapshots are written atomically by a trigger. Clients cannot edit audit history.
create or replace function public.accounting_audit_entry()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  entry_owner uuid;
  entry_date date;
  old_date date;
  before_value jsonb;
  after_value jsonb;
  edit_reason text;
begin
  if TG_OP<>'INSERT' then before_value:=to_jsonb(OLD);old_date:=OLD.date; end if;
  if TG_OP='DELETE' then entry_owner:=OLD.owner_id;entry_date:=OLD.date;
  else entry_owner:=NEW.owner_id;entry_date:=NEW.date;after_value:=to_jsonb(NEW); end if;
  select reopen_reason into edit_reason from public.accounting_closed_days
    where owner_id=entry_owner and date in (entry_date,old_date) and reopened_until>pg_catalog.clock_timestamp()
    order by (date=old_date) desc limit 1;
  insert into public.accounting_audit(owner_id,actor_id,actor_email,date,previous_date,action,reason,before_data,after_data)
    values(entry_owner,coalesce(auth.uid(),entry_owner),auth.jwt()->>'email',entry_date,old_date,TG_OP,edit_reason,before_value,after_value);
  if TG_OP='DELETE' then return OLD; end if;
  return NEW;
end;
$$;
revoke all on function public.accounting_audit_entry() from public;
drop trigger if exists accounting_audit_entry on public.accounting_entries;
create trigger accounting_audit_entry after insert or update or delete on public.accounting_entries
  for each row execute function public.accounting_audit_entry();
notify pgrst,'reload schema';
commit;
