-- ระบบจองคิวลูกค้า: รันทั้งไฟล์ใน Supabase Dashboard > SQL Editor (รันซ้ำได้)
-- จากนั้นเพิ่มบัญชีแอดมินที่ดูรายการจองได้ (เปลี่ยนอีเมลเป็นของร้าน):
--   insert into public.booking_admins select id from auth.users where email = 'owner@example.com' on conflict do nothing;
begin;
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 60),
  phone text not null check (phone ~ '^0[0-9]{8,9}$'),
  service text not null check (char_length(btrim(service)) between 1 and 100),
  booking_date date not null,
  booking_time time not null check (booking_time between '06:00' and '23:00'),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'booked' check (status in ('booked', 'cancelled')),
  created_at timestamptz not null default now()
);
-- เวลาสิ้นสุดของคิว (แถวเดิมที่ยังไม่มีถือว่า 1 ชั่วโมง)
alter table public.bookings add column if not exists end_time time;
update public.bookings set end_time = booking_time + interval '1 hour' where end_time is null;
alter table public.bookings alter column end_time set not null;
alter table public.bookings drop constraint if exists bookings_end_after_start;
alter table public.bookings add constraint bookings_end_after_start check (end_time > booking_time and end_time <= '23:00');
-- shortcut: ช่วงเวลาห้ามทับกันเลย (ช่างคนเดียว) ถ้ามีช่างหลายคนต้องเปลี่ยนเป็นนับจำนวนต่อช่วงเวลา
drop index if exists public.bookings_one_per_slot;
alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap exclude using gist
  (tsrange(booking_date + booking_time, booking_date + end_time) with &&) where (status = 'booked');

create table if not exists public.booking_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.booking_admins enable row level security;
revoke all on public.booking_admins from anon, authenticated;

create or replace function public.is_booking_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.booking_admins where user_id = (select auth.uid()))
$$;
revoke all on function public.is_booking_admin() from public;
grant execute on function public.is_booking_admin() to authenticated;

-- ลูกค้าเห็นแค่ช่วงเวลาที่ถูกจองแล้ว ไม่เห็นชื่อหรือเบอร์ของคนอื่น
drop function if exists public.booking_taken_times(date);
drop function if exists public.booking_taken_ranges(date);
create or replace function public.booking_taken_ranges(from_date date, to_date date)
returns table (booking_date date, start_time time, end_time time)
language sql stable security definer set search_path = '' as $$
  select b.booking_date, b.booking_time, b.end_time from public.bookings b
  where b.status = 'booked' and b.booking_date between from_date and least(to_date, from_date + 62)
  order by b.booking_date, b.booking_time
$$;
revoke all on function public.booking_taken_ranges(date, date) from public;
grant execute on function public.booking_taken_ranges(date, date) to anon, authenticated;

alter table public.bookings enable row level security;
revoke all on public.bookings from anon, authenticated;
grant insert (customer_name, phone, service, booking_date, booking_time, end_time, note) on public.bookings to anon, authenticated;
grant select, update (status) on public.bookings to authenticated;

drop policy if exists bookings_public_insert on public.bookings;
drop policy if exists bookings_admin_select on public.bookings;
drop policy if exists bookings_admin_update on public.bookings;
create policy bookings_public_insert on public.bookings for insert to anon, authenticated
  with check (booking_date between (now() at time zone 'Asia/Bangkok')::date
                               and (now() at time zone 'Asia/Bangkok')::date + 60);
create policy bookings_admin_select on public.bookings for select to authenticated
  using ((select public.is_booking_admin()));
create policy bookings_admin_update on public.bookings for update to authenticated
  using ((select public.is_booking_admin())) with check ((select public.is_booking_admin()));
commit;
