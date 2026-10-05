-- Run once in the existing shop's Supabase SQL Editor. Safe to rerun.
-- Existing records become income; existing owner-only RLS policies remain unchanged.
begin;
alter table public.accounting_entries
  add column if not exists kind text not null default 'income';
alter table public.accounting_entries drop constraint if exists accounting_entries_kind_check;
alter table public.accounting_entries add constraint accounting_entries_kind_check
  check (kind in ('income', 'withdrawal'));
alter table public.accounting_entries drop constraint if exists accounting_entries_withdrawal_positive;
alter table public.accounting_entries add constraint accounting_entries_withdrawal_positive
  check (kind <> 'withdrawal' or cents > 0);
notify pgrst, 'reload schema';
commit;
