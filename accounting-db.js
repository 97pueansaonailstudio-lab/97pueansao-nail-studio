/* Database access uses the signed-in user's JWT. RLS is enforced by Supabase. */
window.createAccountingStore = (client, ownerId) => {
  const table = 'accounting_entries';
  const fields = 'id,date,customer,service,cents,note,version,kind,deposit_id';
  const payload = r => ({owner_id:ownerId,id:r.id,date:r.date,customer:r.customer,service:r.service,cents:r.cents,note:r.note,kind:r.kind||'income',deposit_id:r.deposit_id||null});
  function check(result) { if (result.error) throw result.error; return result.data; }
  function dayState(result,date) {
    const data=check(result),state=Array.isArray(data)?data[0]:data;
    if(!state || state.date!==date)throw conflict();
    return state;
  }
  const conflict = () => Object.assign(new Error('รายการถูกเปลี่ยนจากเครื่องอื่นแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไขอีกครั้ง'),{code:'CONFLICT'});
  return {
    async closedDays() {
      const rows = []; let cursor = null;
      for (;;) {
        let query = client.from('accounting_closed_days').select('date,reopened_until,reopen_reason').eq('owner_id',ownerId).order('date').limit(500);
        if (cursor) query = query.gt('date',cursor);
        const batch = check(await query);
        if (!batch.length) return rows;
        rows.push(...batch); cursor = batch[batch.length-1].date;
      }
    },
    async closeDay(date) {
      return dayState(await client.rpc('accounting_close_day',{p_date:date}),date);
    },
    async reopenDay(date,reason) {
      return dayState(await client.rpc('accounting_reopen_day',{p_date:date,p_reason:reason}),date);
    },
    async history(date,beforeId=null) {
      let query=client.from('accounting_audit').select('id,actor_id,actor_email,date,previous_date,action,reason,before_data,after_data,changed_at')
        .eq('owner_id',ownerId).or(`date.eq.${date},previous_date.eq.${date}`).order('id',{ascending:false}).limit(50);
      if(beforeId!==null)query=query.lt('id',beforeId);
      return check(await query);
    },
    async load() {
      const rows = []; let cursor = null;
      // Keyset pagination also works when the project's API row limit is below 1,000.
      for (;;) {
        let query = client.from(table).select(fields).eq('owner_id',ownerId).order('id').limit(500);
        if (cursor !== null) query = query.gt('id',cursor);
        const batch = check(await query);
        if (!batch.length) return rows;
        rows.push(...batch); cursor = batch[batch.length-1].id;
        if (rows.length > 100000) throw Object.assign(new Error('ข้อมูลเกิน 100,000 รายการ กรุณาติดต่อผู้ดูแล'),{code:'LIMIT'});
      }
    },
    async save(record, previous) {
      let query;
      if (previous) {
        const {owner_id,id,...changes} = payload(record);
        query = client.from(table).update(changes).eq('owner_id',ownerId).eq('id',id).eq('version',previous.version);
      } else query = client.from(table).insert(payload(record));
      const rows = check(await query.select(fields));
      if (rows.length !== 1) throw conflict();
      return rows[0];
    },
    async remove(record) {
      const rows = check(await client.from(table).delete().eq('owner_id',ownerId).eq('id',record.id).eq('version',record.version).select('id'));
      if (rows.length !== 1) throw conflict();
    },
    async import(records) {
      records = [...records.filter(r=>r.kind==='deposit'), ...records.filter(r=>r.kind!=='deposit')];
      let count = 0;
      for (let i=0; i<records.length; i+=200) {
        // Never overwrite a newer cloud entry when importing an old backup.
        const rows = check(await client.from(table).upsert(records.slice(i,i+200).map(payload), {onConflict:'owner_id,id',ignoreDuplicates:true}).select('id'));
        count += rows.length;
      }
      return count;
    }
  };
};
