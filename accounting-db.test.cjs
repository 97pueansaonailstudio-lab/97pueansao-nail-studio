// Run with PGLITE_MODULE pointing to an installed @electric-sql/pglite package.
// This uses an isolated, in-memory PostgreSQL database, never the shop database.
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
      create function auth.jwt() returns jsonb language sql stable as
        $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
        $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema auth to authenticated,anon;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
    `);
    await db.exec(fs.readFileSync('supabase-accounting-setup.sql','utf8'));
    const owner='00000000-0000-0000-0000-000000000001';
    const other='00000000-0000-0000-0000-000000000002';
    const dates=(await db.query(`select
      ((clock_timestamp() at time zone 'Asia/Bangkok')::date-1)::text as yesterday,
      ((clock_timestamp() at time zone 'Asia/Bangkok')::date-2)::text as older,
      ((clock_timestamp() at time zone 'Asia/Bangkok')::date+1)::text as tomorrow`)).rows[0];
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents) values
      ($1,'legacy',$3,1,'legacy',10000),($2,'other-shop',$3,1,'legacy',20000)`,[owner,other,dates.yesterday]);
    await db.exec(fs.readFileSync('supabase-accounting-daily.sql','utf8'));
    await db.exec(fs.readFileSync('supabase-accounting-reopen.sql','utf8'));
    await db.exec(fs.readFileSync('supabase-accounting-reopen.sql','utf8')); // rerunnable
    await db.exec('set role authenticated');
    async function login(id) {
      await db.query(`select set_config('request.jwt.claims',$1,false)`,[JSON.stringify({sub:id,email:id===owner?'owner@example.com':'other@example.com'})]);
    }
    async function rejects(sql,params,pattern) {
      await assert.rejects(db.query(sql,params),pattern);
    }
    await login(owner);
    await rejects(`update public.accounting_entries set cents=11000 where id='legacy'`,[],/Day is closed/);
    await rejects(`select public.accounting_reopen_day($1,' ')`,[dates.yesterday],/Reason/);
    await rejects(`select public.accounting_reopen_day($1,'Correction')`,[dates.tomorrow],/Invalid reopening date/);
    await rejects(`update public.accounting_closed_days set reopened_until=clock_timestamp()+interval '1 year'`,[],/permission denied/);
    await db.query(`select public.accounting_reopen_day($1,'Correct yesterday total')`,[dates.yesterday]);
    const state=(await db.query(`select reopened_until=(((((clock_timestamp() at time zone 'Asia/Bangkok')::date+1)::timestamp) at time zone 'Asia/Bangkok')) as midnight
      from public.accounting_closed_days where date=$1`,[dates.yesterday])).rows[0];
    assert.equal(state.midnight,true,'expiry is the next Bangkok midnight');
    await rejects(`select public.accounting_reopen_day($1,'Duplicate open')`,[dates.yesterday],/already open/);
    await db.query(`update public.accounting_entries set cents=15000 where id='legacy'`);
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents) values($1,'added',$2,2,'income',30000)`,[owner,dates.yesterday]);
    await db.query(`delete from public.accounting_entries where id='added'`);
    const audit=(await db.query(`select * from public.accounting_audit order by id`)).rows;
    assert.deepEqual(audit.map(x=>x.action),['REOPEN','UPDATE','INSERT','DELETE']);
    assert.equal(audit[1].before_data.cents,10000);
    assert.equal(audit[1].after_data.cents,15000);
    assert.equal(audit[1].reason,'Correct yesterday total');
    assert.equal(audit[1].actor_id,owner);
    assert.equal(audit[1].actor_email,'owner@example.com');
    await rejects(`delete from public.accounting_audit`,[],/permission denied/);
    await rejects(`insert into public.accounting_audit(owner_id,actor_id,date,action) values($1,$1,$2,'REOPEN')`,[owner,dates.yesterday],/permission denied/);
    await db.query(`select public.accounting_close_day($1)`,[dates.yesterday]);
    await rejects(`update public.accounting_entries set cents=16000 where id='legacy'`,[],/Day is closed/);
    await db.query(`select public.accounting_reopen_day($1,'Edit older date')`,[dates.older]);
    await rejects(`update public.accounting_entries set date=$1 where id='legacy'`,[dates.older],/Original day is closed/);
    await db.query(`select public.accounting_reopen_day($1,'Deposit correction')`,[dates.yesterday]);
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents,kind) values($1,'deposit',$2,3,'deposit',10000,'deposit')`,[owner,dates.yesterday]);
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents,kind,deposit_id) values($1,'settlement',$2,3,'income',50000,'income','deposit')`,[owner,dates.yesterday]);
    await rejects(`update public.accounting_entries set cents=20000 where id='deposit'`,[],/redeemed deposit/);
    await rejects(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents,kind,deposit_id) values($1,'double-use',$2,3,'income',50000,'income','deposit')`,[owner,dates.yesterday],/unique constraint/);
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents,kind) values($1,'booking-deposit',$2,4,'deposit',10000,'deposit')`,[owner,dates.yesterday]);
    await db.query(`select public.accounting_close_day($1)`,[dates.yesterday]);
    await db.query(`insert into public.accounting_entries(owner_id,id,date,customer,service,cents,kind,deposit_id)
      values($1,'arrival-payment',(clock_timestamp() at time zone 'Asia/Bangkok')::date,1,'income',50000,'income','booking-deposit')`,[owner]);
    const receipt=(await db.query(`select e.cents-d.cents as received,public.accounting_day_is_closed(d.owner_id,d.date) as booking_closed
      from public.accounting_entries e join public.accounting_entries d on d.owner_id=e.owner_id and d.id=e.deposit_id where e.id='arrival-payment'`)).rows[0];
    assert.equal(receipt.received,40000,'arrival receipt subtracts the deposit');
    assert.equal(receipt.booking_closed,true,'settlement works without reopening booking day');
    await login(other);
    assert.equal((await db.query(`select * from public.accounting_audit`)).rows.length,0,'other owner cannot read audit');
    assert.equal((await db.query(`select * from public.accounting_closed_days`)).rows.length,0,'other owner cannot read reopen states');
    assert.equal((await db.query(`update public.accounting_entries set cents=1 where owner_id=$1 returning id`,[owner])).rows.length,0,'other owner cannot change entries');
    await db.query(`select public.accounting_reopen_day($1,'Other owner correction')`,[dates.yesterday]);
    assert.equal((await db.query(`select owner_id from public.accounting_closed_days`)).rows[0].owner_id,other,'RPC uses caller identity');
    await login(owner);
    // Simulate expiry using the database administrator in this isolated test database.
    await db.exec('reset role');
    await db.query(`update public.accounting_closed_days set reopened_until=clock_timestamp()-interval '1 second' where owner_id=$1`,[owner]);
    await db.exec('set role authenticated');
    await rejects(`update public.accounting_entries set cents=20000 where id='legacy'`,[],/Day is closed/);
    await db.exec('set role anon');
    await rejects(`select public.accounting_reopen_day($1,'Anonymous attempt')`,[dates.yesterday],/permission denied/);
    console.log('PASS PostgreSQL: migrations, reason validation, historical add/edit/delete, snapshots, actor identity, reclose, expiry, owner isolation, audit immutability, deposit protection');
  } finally {await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
