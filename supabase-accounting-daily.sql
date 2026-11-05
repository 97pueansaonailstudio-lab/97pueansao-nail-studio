-- Run after supabase-accounting-setup.sql. Includes the withdrawal migration.
begin;
alter table public.accounting_entries add column if not exists kind text not null default 'income';
alter table public.accounting_entries add column if not exists deposit_id text;
alter table public.accounting_entries drop constraint if exists accounting_entries_kind_check;
alter table public.accounting_entries add constraint accounting_entries_kind_check check (kind in ('income','withdrawal','deposit'));
alter table public.accounting_entries drop constraint if exists accounting_entries_withdrawal_positive;
alter table public.accounting_entries add constraint accounting_entries_withdrawal_positive check (kind = 'income' or cents > 0);
alter table public.accounting_entries drop constraint if exists accounting_deposit_link;
alter table public.accounting_entries add constraint accounting_deposit_link check (deposit_id is null or (kind='income' and deposit_id<>id));
alter table public.accounting_entries drop constraint if exists accounting_deposit_reference;
alter table public.accounting_entries add constraint accounting_deposit_reference foreign key (owner_id,deposit_id) references public.accounting_entries(owner_id,id);
create unique index if not exists accounting_deposit_used_once on public.accounting_entries(owner_id,deposit_id) where deposit_id is not null;

create table if not exists public.accounting_closed_days (
  owner_id uuid not null references auth.users(id),
  date date not null check (date between date '1900-01-01' and date '9999-12-31'),
  closed_at timestamptz not null default now(),
  primary key(owner_id,date)
);
alter table public.accounting_closed_days enable row level security;
revoke all on public.accounting_closed_days from anon,authenticated;
grant select,insert on public.accounting_closed_days to authenticated;
drop policy if exists accounting_day_select on public.accounting_closed_days;
drop policy if exists accounting_day_insert on public.accounting_closed_days;
create policy accounting_day_select on public.accounting_closed_days for select to authenticated using ((select auth.uid())=owner_id);
create policy accounting_day_insert on public.accounting_closed_days for insert to authenticated with check ((select auth.uid())=owner_id);

-- All dates before today's Bangkok date close automatically, even with no browser open.
-- Serialize a shop's writes with manual close requests and deposit changes.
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
  if TG_TABLE_NAME='accounting_closed_days' then
    if NEW.date > (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date then
      raise exception 'Cannot close a future day';
    end if;
    NEW.closed_at:=pg_catalog.clock_timestamp(); return NEW;
  end if;
  if entry_date < (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date
     or exists(select 1 from public.accounting_closed_days where owner_id=entry_owner and date=entry_date) then
    raise exception 'Day is closed';
  end if;
  if TG_OP='UPDATE' then
    if OLD.date < (pg_catalog.clock_timestamp() at time zone 'Asia/Bangkok')::date
       or exists(select 1 from public.accounting_closed_days where owner_id=OLD.owner_id and date=OLD.date) then
      raise exception 'Original day is closed';
    end if;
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
revoke all on function public.accounting_guard_day() from public;
drop trigger if exists accounting_guard_day on public.accounting_entries;
create trigger accounting_guard_day before insert or update or delete on public.accounting_entries for each row execute function public.accounting_guard_day();
drop trigger if exists accounting_guard_day on public.accounting_closed_days;
create trigger accounting_guard_day before insert on public.accounting_closed_days for each row execute function public.accounting_guard_day();
notify pgrst,'reload schema';
commit;
