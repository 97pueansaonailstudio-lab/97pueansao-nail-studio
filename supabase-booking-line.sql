-- แจ้งเตือนคิวใหม่เข้ากลุ่ม LINE ของร้าน (LINE Messaging API; line_notify_to = Group ID หรือ User ID) รันหลัง supabase-booking-setup.sql (รันซ้ำได้)
-- โทเคนและ User ID เก็บใน Supabase Vault ห้ามใส่ในไฟล์นี้หรือในหน้าเว็บ (ขั้นตอนอยู่ใน README)
create extension if not exists pg_net;

create or replace function public.booking_line_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  token text;
  target text;
begin
  select decrypted_secret into token from vault.decrypted_secrets where name = 'line_channel_access_token';
  select decrypted_secret into target from vault.decrypted_secrets where name = 'line_notify_to';
  if token is null or target is null then
    return new;
  end if;
  -- pg_net ส่งแบบไม่รอผล การจองจึงไม่ช้าหรือล้มเหลวเพราะ LINE
  perform net.http_post(
    url := 'https://api.line.me/v2/bot/message/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || token),
    body := jsonb_build_object('to', target, 'messages', jsonb_build_array(jsonb_build_object(
      'type', 'text',
      'text', concat_ws(E'\n',
        'มีคิวจองใหม่ 💅',
        'วันที่ ' || to_char(new.booking_date, 'DD/MM/') || (extract(year from new.booking_date)::int + 543)
          || ' เวลา ' || to_char(new.booking_time, 'HH24:MI') || '–' || to_char(new.end_time, 'HH24:MI'),
        'ชื่อ: ' || new.customer_name,
        'โทร: ' || new.phone,
        'บริการ: ' || new.service,
        nullif('หมายเหตุ: ' || new.note, 'หมายเหตุ: ')
      )
    )))
  );
  return new;
exception when others then
  -- แจ้งเตือนพังต้องไม่ทำให้คิวของลูกค้าหาย
  raise warning 'LINE notify failed: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.booking_line_notify() from public;

drop trigger if exists booking_line_notify on public.bookings;
create trigger booking_line_notify after insert on public.bookings
  for each row execute function public.booking_line_notify();
