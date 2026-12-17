// Run with PGLITE_MODULE pointing to an installed @electric-sql/pglite package.
// Isolated in-memory PostgreSQL, never the shop database.
const {PGlite}=require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const fs=require('node:fs');
const assert=require('node:assert/strict');

(async()=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
      grant usage on schema auth to authenticated,anon;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
    `);
    const sql=fs.readFileSync('supabase-booking-setup.sql','utf8');
    // a table from the first version (no end_time) must upgrade cleanly
    const firstVersionTable=sql.slice(sql.indexOf('create table if not exists public.bookings'),sql.indexOf(');')+2);
    await db.exec(firstVersionTable+`
      insert into public.bookings(customer_name,phone,service,booking_date,booking_time) values('Old','0812345678','gel',current_date+30,'15:00')`);
    await db.exec(sql);
    await db.exec(sql); // rerunnable
    await db.exec(`insert into public.booking_admins values ('00000000-0000-0000-0000-000000000001')`);
    const {soon,later,weekly,weeklyDow,tooFar,past}=(await db.query(`select
      ((now() at time zone 'Asia/Bangkok')::date+1)::text as soon,
      ((now() at time zone 'Asia/Bangkok')::date+2)::text as later,
      ((now() at time zone 'Asia/Bangkok')::date+3)::text as weekly,
      extract(dow from (now() at time zone 'Asia/Bangkok')::date+3)::int as "weeklyDow",
      ((now() at time zone 'Asia/Bangkok')::date+61)::text as "tooFar",
      ((now() at time zone 'Asia/Bangkok')::date-1)::text as past`)).rows[0];
    const book=(date,time,end,phone='0812345678')=>db.query(
      `insert into public.bookings(customer_name,phone,service,booking_date,booking_time,end_time) values('Ann',$4,'gel',$1,$2,$3)`,[date,time,end,phone]);
    assert.equal((await db.query(`select end_time from public.bookings where customer_name='Old'`)).rows[0].end_time,'16:00:00','old rows get 1 hour');
    await db.exec(`delete from public.bookings`);
    const as=async(role,sub)=>{
      await db.exec(`reset role`);
      await db.query(`select set_config('request.jwt.claims',$1,false)`,[sub?JSON.stringify({sub}):'']);
      await db.exec(`set role ${role}`);
    };

    await as('anon');
    await book(soon,'10:00','12:00');
    await assert.rejects(book(soon,'11:00','13:00','0899999999'),/bookings_no_overlap/,'overlapping range');
    await assert.rejects(book(soon,'09:00','11:00','0899999999'),/bookings_no_overlap/,'overlapping start');
    await book(soon,'12:00','13:00','0899999999'); // back-to-back is fine
    await assert.rejects(book(soon,'14:00','14:00'),/bookings_end_after_start/,'end must be after start');
    await assert.rejects(book(past,'11:00','12:00'),/row-level security/,'past date');
    await assert.rejects(book(tooFar,'11:00','12:00'),/row-level security/,'too far ahead');
    await assert.rejects(book(soon,'15:00','16:00','12345'),/check constraint/,'bad phone');
    await assert.rejects(db.query(`insert into public.bookings(customer_name,phone,service,booking_date,booking_time,status) values('x','0812345678','gel',$1,'12:00','cancelled')`,[soon]),/permission denied/,'anon cannot set status');
    await assert.rejects(db.query(`select * from public.bookings`),/permission denied/,'anon cannot read bookings');
    assert.deepEqual((await db.query(`select booking_date::text,start_time,end_time from public.booking_taken_ranges($1,$2)`,[soon,tooFar])).rows,
      [{booking_date:soon,start_time:'10:00:00',end_time:'12:00:00'},{booking_date:soon,start_time:'12:00:00',end_time:'13:00:00'}],'customers see ranges only');

    await as('authenticated','00000000-0000-0000-0000-000000000002');
    assert.equal((await db.query(`select * from public.bookings`)).rows.length,0,'non-admin sees nothing');
    await assert.rejects(db.query(`select * from public.booking_admins`),/permission denied/);

    await as('authenticated','00000000-0000-0000-0000-000000000001');
    assert.equal((await db.query(`select * from public.bookings`)).rows[0].phone,'0812345678','admin sees bookings');
    await assert.rejects(db.query(`update public.bookings set phone='0800000000'`),/permission denied/,'admin edits status only');
    await db.query(`update public.bookings set status='cancelled' where booking_time='10:00'`);

    await as('anon');
    await book(soon,'10:00','12:00','0899999999'); // cancelled range can be rebooked

    // LINE notify: stub Supabase's pg_net and Vault, nothing is sent to LINE
    await db.exec(`reset role;
      create schema net;
      create table net.calls(url text, headers jsonb, body jsonb);
      create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
        returns bigint language sql as $$ insert into net.calls values (url, headers, body) returning 1::bigint $$;
      create schema vault;
      create table vault.decrypted_secrets(name text, decrypted_secret text);`);
    const lineSql=fs.readFileSync('supabase-booking-line.sql','utf8').replace('create extension if not exists pg_net;','');
    await db.exec(lineSql);
    await db.exec(lineSql); // rerunnable
    const calls=async()=>{ await db.exec(`reset role`); return (await db.query(`select * from net.calls`)).rows; };
    await as('anon');
    await book(soon,'14:00','15:00');
    assert.equal((await calls()).length,0,'no secrets, no call, booking still saved');
    await db.exec(`reset role; insert into vault.decrypted_secrets values ('line_channel_access_token','test-token'),('line_notify_to','Utest')`);
    await as('anon');
    await db.query(`insert into public.bookings(customer_name,phone,service,booking_date,booking_time,end_time,note)
      values('Ann','0812345678','gel',$1,'16:00','18:00','ลายดอกไม้')`,[soon]);
    const [call]=await calls();
    assert.equal(call.url,'https://api.line.me/v2/bot/message/push');
    assert.equal(call.headers.Authorization,'Bearer test-token');
    assert.equal(call.body.to,'Utest');
    const [y,m,d]=soon.split('-');
    assert.equal(call.body.messages[0].text,
      `มีคิวจองใหม่ 💅\nวันที่ ${d}/${m}/${Number(y)+543} เวลา 16:00–18:00\nชื่อ: Ann\nโทร: 0812345678\nบริการ: gel\nหมายเหตุ: ลายดอกไม้`);
    await db.exec(`reset role; create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language plpgsql as $$ begin raise exception 'network down'; end $$;`);
    await as('anon');
    await book(soon,'19:00','20:00','0855555555'); // LINE failure must not lose the booking
    await db.exec('reset role');
    assert.equal((await db.query(`select count(*)::int as n from public.bookings where booking_date=$1 and booking_time='19:00'`,[soon])).rows[0].n,1);

    // phone limit: at most 2 upcoming bookings per phone, admins exempt
    await as('anon');
    await assert.rejects(book(later,'09:00','10:00','0899999999'),/booking_phone_limit/,'third upcoming booking for a phone');
    await book(later,'09:00','10:00','0866666666');
    await db.exec(`reset role; insert into public.bookings(customer_name,phone,service,booking_date,booking_time,end_time)
      values('Past','0877777777','gel',$1::date,'09:00','10:00'),('Past','0877777777','gel',$1::date-1,'09:00','10:00')`.replace(/\$1/g,`'${past}'`));
    await as('anon');
    await book(later,'11:00','12:00','0877777777'); // past bookings don't count
    await as('authenticated','00000000-0000-0000-0000-000000000001');
    await book(later,'13:00','14:00','0899999999'); // admin books for a customer past the limit

    // shop holidays: admins manage them, everyone can read them, nobody can book them
    const closed=(date,weekday)=>db.query(`insert into public.booking_closed(closed_date,weekday,note) values($1,$2,'holiday')`,[date,weekday]);
    await closed(later,null);
    await closed(null,weeklyDow);
    await assert.rejects(closed(later,null),/booking_closed_one_date/,'same date twice');
    await assert.rejects(closed(null,null),/check constraint/,'date or weekday required');
    await assert.rejects(closed(later,1),/check constraint/,'not both');
    await as('authenticated','00000000-0000-0000-0000-000000000002');
    await assert.rejects(closed(soon,null),/row-level security/,'non-admin cannot add holidays');
    await as('anon');
    await assert.rejects(closed(soon,null),/permission denied/,'anon cannot add holidays');
    assert.equal((await db.query(`select * from public.booking_closed`)).rows.length,2,'anyone can read holidays');
    await assert.rejects(book(later,'15:00','16:00','0811111111'),/row-level security/,'closed date');
    await assert.rejects(book(weekly,'15:00','16:00','0811111111'),/row-level security/,'closed weekday');
    await as('authenticated','00000000-0000-0000-0000-000000000001');
    await db.query(`delete from public.booking_closed where closed_date=$1`,[later]);
    await as('anon');
    await book(later,'15:00','16:00','0811111111'); // reopened after the holiday is removed
    console.log('booking-db tests passed');
  } finally {
    await db.close();
  }
})().catch(error=>{console.error(error);process.exit(1);});
