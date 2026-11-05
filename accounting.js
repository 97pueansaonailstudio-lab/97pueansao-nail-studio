(() => {
  'use strict';
  const KEY = '97pueansao.income.v1';
  const $ = id => document.getElementById(id);
  const money = cents => new Intl.NumberFormat('th-TH', { style: 'currency', currency: 'THB' }).format(cents / 100);
  const dateKey = date => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  let today = dateKey(new Date());
  let closedDays = [], selectedDay = null;
  const expandedDays = new Set();
  const reopened = date => closedDays.find(d=>d.date===date && d.reopened_until && new Date(d.reopened_until).getTime()>Date.now());
  const isClosed = date => !reopened(date) && (date < dateKey(new Date()) || closedDays.some(d=>d.date===date));
  const setDayState = state => {closedDays=[...closedDays.filter(d=>d.date!==state.date),state];};
  const dayStatus = date => reopened(date)?'เปิดแก้ไขย้อนหลัง':isClosed(date)?'ปิดแล้ว':date>today?'ยังไม่ถึงวัน':'เปิดอยู่';
  let historyRevision=0, historyCursor=null;
  let settlement=null;
  const isDeposit = r => r.kind === 'deposit';
  const depositUsed = id => records.some(r=>r.deposit_id===id);
  const canSettle = r => r && isDeposit(r) && !depositUsed(r.id) && r.date<=dateKey(new Date()) && !isClosed(dateKey(new Date()));
  const cash = r => r.cents - (r.deposit_id ? (records.find(d=>d.id===r.deposit_id)?.cents || 0) : 0);
  const sum = list => list.reduce((total,r)=>total+cash(r),0);
  const isServiceIncome = r => !isWithdrawal(r) && !isDeposit(r);
  const nextCustomer = date => Math.min(999, 1 + records.filter(r=>isServiceIncome(r)&&r.date===date).reduce((max,r)=>Math.max(max,r.customer),0));
  const formatDate = value => new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' }).format(new Date(value + 'T12:00:00+07:00'));

  let mode = 'income';
  const isWithdrawal = r => r.kind === 'withdrawal';
  let records = [], editing = null, deleting = null, writable = false;
  let store = null, owner = null, busy = false, epoch = 0;
  function message(text, error=false) { $('message').textContent=text; $('message').classList.toggle('error',error); }
  function validDate(value) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '1900-01-01' && value <= '9999-12-31' && dateKey(new Date(value + 'T12:00:00+07:00')) === value; }
  function validRecords(value) {
    return Array.isArray(value) && value.length <= 100000 && new Set(value.map(r => r?.id)).size === value.length && value.every(r => r && (r.kind === undefined || ['income','withdrawal','deposit'].includes(r.kind)) && ((!isWithdrawal(r) && !isDeposit(r)) || r.cents > 0) && typeof r.id === 'string' && r.id.length > 0 && r.id.length < 100 && validDate(r.date) && Number.isInteger(r.customer) && r.customer >= 1 && r.customer <= 999 && typeof r.service === 'string' && r.service.length > 0 && r.service.length <= 100 && Number.isSafeInteger(r.cents) && r.cents >= 0 && r.cents <= 999999900 && typeof r.note === 'string' && r.note.length <= 200 && (r.deposit_id == null || (r.kind === 'income' && typeof r.deposit_id === 'string' && r.deposit_id.length > 0 && r.deposit_id.length < 100)));
  }

  function errorText(error) {
    if (['42703','PGRST204','PGRST202','42883'].includes(error.code)) return 'กรุณารัน supabase-accounting-reopen.sql ใน Supabase แล้วกดโหลดข้อมูลล่าสุด';
    if (['42P01','PGRST205'].includes(error.code)) return 'กรุณารันไฟล์ตั้งค่าฐานข้อมูลตาม README รวมถึง supabase-accounting-reopen.sql แล้วโหลดข้อมูลล่าสุด';
    if (error.code === '42501') return 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงข้อมูล กรุณาตรวจสอบการเข้าสู่ระบบและตั้งค่าฐานข้อมูล';
    if (['P0001','23503','23505','23514'].includes(error.code)) return 'วันอาจปิดแล้ว หรือมัดจำถูกใช้แล้ว / ยอดไม่ถูกต้อง กรุณาโหลดข้อมูลล่าสุด';
    if (['CONFLICT','LIMIT'].includes(error.code)) return error.message;
    return 'ติดต่อฐานข้อมูลไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วโหลดข้อมูลล่าสุดก่อนลองอีกครั้ง';
  }
  function controls() {
    const blocked=!writable || busy || !window.accountingAuthorized?.();
    $('entryForm').inert=blocked;
    $('closeDay').disabled=blocked || !selectedDay || isClosed(selectedDay);
    $('reopenDay').disabled=blocked || !selectedDay || !isClosed(selectedDay);
    $('viewToday').disabled=blocked;
    for(const id of ['save','import','migrate','confirmDelete','withdraw','withdrawMode','incomeMode','depositMode','confirmCloseDay','confirmReopen']) $(id).disabled=blocked;
    $('reopenReason').disabled=blocked;
    $('settleTotal').disabled=blocked;
    $('confirmSettle').disabled=blocked || !settlement || settlement.date!==dateKey(new Date()) || !canSettle(records.find(r=>r.id===settlement.id));
    $('loadHistory').disabled=blocked;
    $('save').disabled=blocked || isClosed($('date').value);
    $('backup').disabled=blocked;
    $('refresh').disabled=busy || !owner;
    for(const button of $('rows').querySelectorAll('button')) {
      const record=records.find(r=>r.id===button.dataset.id);
      button.disabled=blocked || (button.dataset.action==='settle' ? !canSettle(record) : button.dataset.id ? isClosed(record?.date || '') : false);
    }
    $('dbStatus').textContent=busy?'กำลังเชื่อมต่อ…':writable?'เชื่อมต่อฐานข้อมูลแล้ว':'ยังไม่พร้อมใช้งาน';
  }
  function customers(selected = nextCustomer($('date').value)) { $('customer').replaceChildren(); for (let n = 1; n <= Math.min(999, Math.max(10, selected, ...records.filter(r => isServiceIncome(r) && r.date === $('date').value).map(r => r.customer + 1))); n++) { const o = new Option('ลูกค้าคนที่ ' + n, n); $('customer').add(o); } $('customer').value = selected; }
  function setMode(next) {
    mode=next;const withdrawal=mode==='withdrawal';
    for(const id of ['customer']) { $(id).closest('label').hidden=withdrawal;$(id).required=!withdrawal; }
    $('price').min=withdrawal||mode==='deposit'?'0.01':'0';
    $('depositLinkLabel').hidden=mode!=='income';
    $('priceLabel').textContent=withdrawal?'ยอดเบิก (บาท)':mode==='deposit'?'ยอดรับมัดจำ (บาท)':'ยอดค่าบริการเต็ม (บาท)';
    $('formTitle').textContent=(editing?'แก้ไข':'บันทึก')+(withdrawal?'การเบิกเงิน':mode==='deposit'?'มัดจำ':'รายรับ');
    $('save').textContent=withdrawal?'บันทึกเบิกเงิน':mode==='deposit'?'บันทึกมัดจำ':'บันทึกรายรับ';
    $('incomeMode').setAttribute('aria-pressed',String(mode==='income'));$('withdrawMode').setAttribute('aria-pressed',String(withdrawal));
    $('depositMode').setAttribute('aria-pressed',String(mode==='deposit')); depositOptions();
  }
  function begin(next) {reset();setMode(next);controls();$('date').focus();}
  function reset() { editing = null; $('entryForm').reset(); $('date').value = today; customers(); $('formTitle').textContent = 'บันทึกรายรับ'; $('save').textContent = 'บันทึกรายการ'; $('cancel').hidden = true; setMode('income'); }
  function cell(row, text, className) { const td = document.createElement('td'); td.textContent = text; if (className) td.className = className; row.append(td); return td; }
  function render() {
    const month = $('month').value; const selected = records.filter(r => r.date.startsWith(month));
    const daily = records.filter(r => !isWithdrawal(r) && r.date === today); const income=selected.filter(r=>!isWithdrawal(r)); const withdrawals=selected.filter(isWithdrawal); const total = sum(income);
    $('withdrawTotal').textContent=money(sum(withdrawals));$('withdrawCount').textContent=withdrawals.length+' รายการ';$('netTotal').textContent=money(total-sum(withdrawals));
    $('todayTotal').textContent = money(sum(daily)); $('todayCount').textContent = daily.length + ' รายการ'; $('monthTotal').textContent = money(total); $('monthCount').textContent = income.length; $('average').textContent = money(income.length ? Math.round(total / income.length) : 0); $('monthLabel').textContent = month;
    $('resultCount').textContent = selected.length + ' รายการ'; $('tableTotal').textContent = 'คงเหลือ ' + money(total-sum(withdrawals)); $('rows').replaceChildren();
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(today + 'T12:00:00+07:00'); d.setUTCDate(d.getUTCDate() - 6 + i); const key = dateKey(d); return { key, total: sum(records.filter(r => !isWithdrawal(r) && r.date === key)) }; }); const max = Math.max(1, ...days.map(d => d.total)); $('chart').replaceChildren();
    for (const d of days) { const day = document.createElement('button'); day.type='button'; day.addEventListener('click',()=>openDay(d.key)); day.className = 'day'; day.setAttribute('aria-label', formatDate(d.key) + ' ' + money(d.total)); const value = document.createElement('b'); value.textContent = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(d.total / 100); const bar = document.createElement('div'); bar.className = 'bar'; bar.style.height = (d.total / max * 92 + 2) + 'px'; const label = document.createElement('span'); label.textContent = d.key.slice(8) + '/' + d.key.slice(5, 7); day.append(value, bar, label); $('chart').append(day); }
    renderDays(); if(selectedDay && $('dayDialog').open) renderDay();
  }

  function typeLabel(r) {
    if(isWithdrawal(r))return 'เบิกเงิน';
    if(isDeposit(r))return records.some(x=>x.deposit_id===r.id)?'มัดจำ · ใช้แล้ว':'มัดจำ · ยังไม่ใช้';
    return r.deposit_id?'ชำระส่วนที่เหลือ (เต็ม '+money(r.cents)+')':'รายรับ';
  }
  function depositOptions(selected = $('depositLink').value) {
    $('depositLink').replaceChildren(new Option('ไม่ใช้มัดจำ',''));
    for(const r of records.filter(r=>isDeposit(r) && r.date <= $('date').value && !records.some(x=>x.id!==editing && x.deposit_id===r.id))) {
      $('depositLink').add(new Option(formatDate(r.date)+' · คนที่ '+r.customer+' · '+money(r.cents),r.id));
    }
    $('depositLink').value=selected || ''; paymentPreview();
  }
  function paymentPreview() {
    const deposit=records.find(r=>r.id===$('depositLink').value);
    const amount=Math.round(Number($('price').value)*100);
    $('paymentPreview').textContent=mode==='income'?'รับเพิ่มในวันที่เลือก '+money(amount-(deposit?.cents||0))+(deposit?' · หักมัดจำ '+money(deposit.cents):''):mode==='deposit'?'มัดจำจะนับเป็นเงินรับในวันที่รับเงินจริง':'';
  }
  function totalsFor(date) {
    const list=records.filter(r=>r.date===date);
    const income=sum(list.filter(r=>!isWithdrawal(r)&&!isDeposit(r)));
    const deposits=sum(list.filter(isDeposit)), withdrawals=sum(list.filter(isWithdrawal));
    return {list,income,deposits,withdrawals,net:income+deposits-withdrawals};
  }
  function renderDays() {
    $('rows').replaceChildren();
    const month=$('month').value;
    const dates=[...new Set(records.filter(r=>r.date.startsWith(month)).map(r=>r.date))].sort();
    if(!dates.length){const empty=document.createElement('p');empty.className='empty';empty.textContent='ยังไม่มีรายการในเดือนนี้';$('rows').append(empty);}
    for(const date of dates) {
      const t=totalsFor(date);
      const details=document.createElement('details');details.className='ledger-day';details.dataset.date=date;
      details.open=expandedDays.has(date);
      details.addEventListener('toggle',()=>{if(details.open)expandedDays.add(date);else expandedDays.delete(date);});
      const summary=document.createElement('summary');
      const heading=document.createElement('span');heading.className='ledger-day-heading';
      const title=document.createElement('strong');title.textContent=formatDate(date);
      const status=document.createElement('small');status.textContent=t.list.length+' รายการ · '+dayStatus(date);
      heading.append(title,status);
      const totals=document.createElement('span');totals.className='ledger-day-totals';
      const net=document.createElement('strong');net.textContent='คงเหลือ '+money(t.net);
      const breakdown=document.createElement('small');breakdown.textContent='รับรวม '+money(t.income+t.deposits)+' · เบิก '+money(t.withdrawals);
      totals.append(net,breakdown);summary.append(heading,totals);details.append(summary);
      const content=document.createElement('div');content.className='ledger-day-content';
      const tools=document.createElement('div');tools.className='ledger-day-tools';
      const depositTotal=document.createElement('span');depositTotal.className='muted';depositTotal.textContent='รายรับ '+money(t.income)+' · มัดจำ '+money(t.deposits);
      const view=document.createElement('button');view.type='button';view.dataset.day=date;view.textContent=isClosed(date)||date>today?'ดูสรุปวัน':'สรุป / ปิดร้าน';
      tools.append(depositTotal,view);content.append(tools);
      const wrap=document.createElement('div');wrap.className='table-wrap';
      const table=document.createElement('table');const thead=document.createElement('thead');const header=document.createElement('tr');
      for(const text of ['ลูกค้า','ประเภท','รับ / จ่ายจริง','จัดการ']){const th=document.createElement('th');th.textContent=text;if(text==='รับ / จ่ายจริง')th.className='amount';header.append(th);}
      thead.append(header);table.append(thead);const body=document.createElement('tbody');
      for(const record of [...t.list].sort((a,b)=>a.customer-b.customer || a.id.localeCompare(b.id))) {
        const tr=document.createElement('tr');cell(tr,isWithdrawal(record)?'เบิกเงิน':'คนที่ '+record.customer);cell(tr,typeLabel(record));cell(tr,(isWithdrawal(record)?'− ':'')+money(cash(record)),isWithdrawal(record)?'amount withdrawal-amount':'amount');
        const actions=cell(tr,'');const group=document.createElement('div');group.className='actions';actions.append(group);
        for(const [action,label] of [['edit','แก้ไข'],['delete','ลบ']]) {
          const button=document.createElement('button');button.type='button';button.textContent=label;button.className=action;button.dataset.id=record.id;button.dataset.action=action;
          button.setAttribute('aria-label',label+' '+formatDate(date)+(isWithdrawal(record)?' เบิกเงิน':' ลูกค้าคนที่ '+record.customer));group.append(button);
        }
        if(isDeposit(record) && !depositUsed(record.id)) {
          const button=document.createElement('button');button.type='button';button.className='settle';button.textContent='ชำระส่วนที่เหลือ';button.dataset.id=record.id;button.dataset.action='settle';
          button.setAttribute('aria-label','ชำระส่วนที่เหลือ มัดจำลูกค้าคนที่ '+record.customer+' '+formatDate(record.date));group.append(button);
        }
        body.append(tr);
      }
      table.append(body);wrap.append(table);content.append(wrap);details.append(content);$('rows').append(details);
    }
  }
  function clearHistory() {historyRevision++;historyCursor=null;$('auditRows').replaceChildren();$('auditStatus').textContent='';$('moreHistory').hidden=true;}
  function openDay(date) { if(!writable || !window.accountingAuthorized?.())return;selectedDay=date;clearHistory();renderDay();$('dayDialog').showModal();controls(); }
  function renderDay() {
    const t=totalsFor(selectedDay);$('dayTitle').textContent='สรุป '+formatDate(selectedDay);
    const open=reopened(selectedDay);
    $('dayStatus').textContent=open?'เปิดแก้ไขถึง '+new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(open.reopened_until))+' · เหตุผล: '+open.reopen_reason:dayStatus(selectedDay);
    $('dayTotals').replaceChildren();
    for(const [label,value] of [['รายรับส่วนค่าบริการ',t.income],['รับมัดจำ',t.deposits],['รับรวม',t.income+t.deposits],['เบิกเงิน',t.withdrawals],['คงเหลือสุทธิ',t.net]]) {
      const p=document.createElement('p');p.textContent=label+' '+money(value);$('dayTotals').append(p);
    }
    $('dayRows').replaceChildren();
    for(const r of [...t.list].sort((a,b)=>a.customer-b.customer)) {const tr=document.createElement('tr');cell(tr,isWithdrawal(r)?'—':'คนที่ '+r.customer);cell(tr,typeLabel(r));cell(tr,(isWithdrawal(r)?'− ':'')+money(cash(r)),'amount');$('dayRows').append(tr);}
    if(!t.list.length){const tr=document.createElement('tr');cell(tr,'ยังไม่มีรายการ','empty').colSpan=3;$('dayRows').append(tr);}
    $('closeDay').hidden=selectedDay>today || isClosed(selectedDay);
    $('closeDay').textContent='ปิดวันที่ '+formatDate(selectedDay);
    $('reopenDay').hidden=selectedDay>today || !isClosed(selectedDay);
  }
  function paint(){render();controls();}
  function localNotice() {
    try { const raw=localStorage.getItem(KEY); const data=raw?JSON.parse(raw):[];
      $('localMigration').hidden=!data.length;
      $('localCount').textContent=validRecords(data)?'พบข้อมูลเดิมในเครื่อง '+data.length+' รายการ เลือกย้ายเข้าบัญชีที่กำลังใช้งานได้ (ข้อมูลเดิมยังเก็บไว้)':'อ่านข้อมูลเดิมไม่ได้ กรุณาใช้ไฟล์สำรอง';
    } catch { $('localMigration').hidden=false; $('localCount').textContent='อ่านข้อมูลเดิมไม่ได้ กรุณาใช้ไฟล์สำรอง'; }
  }
  async function reload() {
    if(!store || busy)return;
    const token=epoch, db=store;busy=true;writable=false;controls();message('กำลังโหลดข้อมูลจากฐานข้อมูล…');
    try { const loaded=await db.load();if(token!==epoch)return;if(!validRecords(loaded))throw new Error('invalid');records=loaded;closedDays=await db.closedDays();if(token!==epoch)return;writable=true;reset();message('โหลดข้อมูลล่าสุดแล้ว'); }
    catch(error){if(token===epoch){records=[];message(errorText(error),true);}}
    finally{if(token===epoch){busy=false;paint();localNotice();}}
  }
  window.accountingClear=()=>{epoch++;owner=null;store=null;records=[];closedDays=[];selectedDay=null;settlement=null;expandedDays.clear();clearHistory();writable=false;busy=false;reset();paint();};
  window.accountingSetUser=async(client,user)=>{
    if(owner===user.id && (writable||busy))return;
    window.accountingClear();owner=user.id;store=window.createAccountingStore(client,user.id);await reload();
  };
  async function mutate(operation,onSuccess) {
    if(!writable || busy || !store || !window.accountingAuthorized?.())return;
    const token=epoch,db=store;busy=true;controls();message('กำลังบันทึกลงฐานข้อมูล…');
    try { const result=await operation(db);if(token!==epoch)return;onSuccess(result);clearHistory(); }
    catch(error){if(token===epoch){writable=false;const text=errorText(error)+' หากการเชื่อมต่อขาดระหว่างบันทึก ให้ตรวจรายการล่าสุดก่อนบันทึกซ้ำ';message(text,true);if($('reopenDialog').open)$('reopenMessage').textContent=text;if($('settleDialog').open)$('settleMessage').textContent=text;}}
    finally{if(token===epoch){busy=false;paint();}}
  }
  $('month').value=today.slice(0,7);$('todayLabel').textContent='ภาพรวมรายรับ · '+formatDate(today);reset();paint();
  $('refresh').addEventListener('click',reload);
  $('viewToday').addEventListener('click',()=>openDay(today));
  $('dismissDay').addEventListener('click',()=>$('dayDialog').close());
  function openSettlement(record) {
    if(!canSettle(record)){message('มัดจำอาจใช้แล้ว หรือวันนี้ปิดร้านแล้ว กรุณาโหลดข้อมูลล่าสุด',true);return;}
    settlement={id:record.id,date:dateKey(new Date())};
    $('settleSummary').textContent='มัดจำวันที่ '+formatDate(record.date)+' · ลูกค้าคนที่ '+record.customer+' · รับไว้ '+money(record.cents)+' · บันทึกรับส่วนที่เหลือวันที่ '+formatDate(settlement.date);
    $('settleTotal').value='';$('settleTotal').min=(record.cents/100).toFixed(2);$('settleMessage').textContent='';settlementPreview();controls();$('settleDialog').showModal();$('settleTotal').focus();
  }
  function settlementPreview() {
    const deposit=records.find(r=>r.id===settlement?.id),value=$('settleTotal').value;
    const total=Math.round(Number(value)*100);
    $('settlePreview').textContent=!deposit || value===''?'กรอกยอดค่าบริการเต็มเพื่อคำนวณเงินที่ต้องรับเพิ่ม':!Number.isSafeInteger(total)||total<deposit.cents||total>999999900?'ยอดค่าบริการเต็มต้องไม่น้อยกว่ามัดจำ และไม่เกิน 9,999,999 บาท':'ต้องรับเพิ่ม '+money(total-deposit.cents)+' · หักมัดจำ '+money(deposit.cents);
  }
  $('settleTotal').addEventListener('input',settlementPreview);
  $('cancelSettle').addEventListener('click',()=>{$('settleDialog').close();settlement=null;});
  $('settleDialog').addEventListener('close',()=>{settlement=null;});
  $('settleForm').addEventListener('submit',async event=>{
    event.preventDefault();if(!writable || busy || !window.accountingAuthorized?.() || !settlement || !$('settleForm').reportValidity())return;
    const deposit=records.find(r=>r.id===settlement.id),date=dateKey(new Date());
    if(settlement.date!==date){$('settleMessage').textContent='วันเปลี่ยนแล้ว กรุณาปิดหน้าต่างและกดชำระใหม่เพื่อบันทึกวันที่ถูกต้อง';return;}
    if(!canSettle(deposit)){$('settleMessage').textContent='มัดจำอาจใช้แล้ว หรือวันนี้ปิดร้านแล้ว กรุณาโหลดข้อมูลล่าสุด';return;}
    const cents=Math.round(Number($('settleTotal').value)*100);
    const record={id:globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2),date,kind:'income',customer:nextCustomer(date),service:'รายรับ',cents,note:'',deposit_id:deposit.id};
    if($('settleTotal').value==='' || cents<deposit.cents || !validRecords([record])){$('settleMessage').textContent='กรุณาตรวจสอบยอดค่าบริการเต็ม ต้องไม่น้อยกว่ามัดจำ';return;}
    await mutate(db=>db.save(record,null),saved=>{
      records=[...records,saved];settlement=null;$('settleDialog').close();reset();$('date').value=saved.date;customers();depositOptions();$('month').value=saved.date.slice(0,7);expandedDays.add(saved.date);
      message('รับส่วนที่เหลือ '+money(cash(saved))+' แล้ว · มัดจำถูกใช้แล้ว');
    });
  });
  $('reopenDay').addEventListener('click',()=>{
    if(!writable || busy || !selectedDay || !isClosed(selectedDay))return;
    $('reopenSummary').textContent='เปิดวันที่ '+formatDate(selectedDay)+' เพื่อเพิ่ม แก้ไข หรือลบรายการ และปิดอีกครั้งเมื่อเสร็จ (ปิดอัตโนมัติเมื่อถึงเที่ยงคืนวันนี้)';
    $('reopenReason').value='';$('reopenMessage').textContent='';$('reopenDialog').showModal();
  });
  $('cancelReopen').addEventListener('click',()=>$('reopenDialog').close());
  $('reopenForm').addEventListener('submit',async event=>{
    event.preventDefault();const date=selectedDay,reason=$('reopenReason').value.trim();
    if(!writable || busy || !date || !isClosed(date))return;
    if(reason.length<3 || reason.length>500){$('reopenMessage').textContent='กรุณาระบุเหตุผล 3–500 ตัวอักษร';return;}
    await mutate(db=>db.reopenDay(date,reason),state=>{
      setDayState(state);reset();$('date').value=date;$('month').value=date.slice(0,7);customers();depositOptions();expandedDays.add(date);
      $('reopenDialog').close();$('dayDialog').close();message('เปิดวันที่ '+formatDate(date)+' แล้ว แก้ไขรายการได้ และอย่าลืมปิดวันอีกครั้งเมื่อเสร็จ');
    });
  });
  function auditRecord(data) {
    if(!data)return '—';
    return formatDate(data.date)+' · ลูกค้าคนที่ '+data.customer+' · '+(isWithdrawal(data)?'เบิกเงิน':isDeposit(data)?'มัดจำ':'รายรับ')+' · ยอดเต็ม '+money(data.cents)
      +(data.deposit_id?' · ใช้มัดจำ '+data.deposit_id:'')+(data.service?' · บริการเดิม: '+data.service:'')+(data.note?' · หมายเหตุเดิม: '+data.note:'');
  }
  async function loadHistory(append=false) {
    if(!writable || busy || !store || !selectedDay || !window.accountingAuthorized?.())return;
    if(!append)clearHistory();
    const revision=++historyRevision,token=epoch,date=selectedDay,db=store;
    $('loadHistory').disabled=true;$('moreHistory').disabled=true;$('auditStatus').textContent='กำลังโหลดประวัติ…';
    try {
      const list=await db.history(date,append?historyCursor:null);
      if(revision!==historyRevision || token!==epoch || date!==selectedDay)return;
      const labels={INSERT:'เพิ่มรายการ',UPDATE:'แก้ไขรายการ',DELETE:'ลบรายการ',REOPEN:'เปิดวันเพื่อแก้ไข',CLOSE:'ปิดวัน'};
      for(const item of list) {
        const article=document.createElement('article');article.className='audit-item';
        const title=document.createElement('strong');title.textContent=labels[item.action]||item.action;
        const by=document.createElement('p');by.textContent=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(new Date(item.changed_at))+' · '+(item.actor_email||item.actor_id);
        article.append(title,by);
        if(item.reason){const reason=document.createElement('p');reason.textContent='เหตุผล: '+item.reason;article.append(reason);}
        if(['INSERT','UPDATE','DELETE'].includes(item.action)) {
          for(const [label,data] of [['ก่อน',item.before_data],['หลัง',item.after_data]]) {const p=document.createElement('p');p.textContent=label+': '+auditRecord(data);article.append(p);}
        }
        $('auditRows').append(article);
      }
      historyCursor=list.length?list[list.length-1].id:historyCursor;
      $('moreHistory').hidden=list.length<50;
      $('auditStatus').textContent=$('auditRows').children.length?'แสดง '+$('auditRows').children.length+' เหตุการณ์ล่าสุด':'ยังไม่มีประวัติ (เริ่มเก็บหลังติดตั้งระบบเปิดวันย้อนหลัง)';
    } catch(error){if(revision===historyRevision && token===epoch)$('auditStatus').textContent=errorText(error);}
    finally{if(revision===historyRevision && token===epoch){$('loadHistory').disabled=false;$('moreHistory').disabled=false;}}
  }
  $('loadHistory').addEventListener('click',()=>loadHistory());
  $('moreHistory').addEventListener('click',()=>loadHistory(true));
  $('price').addEventListener('input',paymentPreview);
  $('depositLink').addEventListener('change',paymentPreview);
  $('closeDay').addEventListener('click',()=>{
    if(!writable || busy || isClosed(selectedDay))return;
    const t=totalsFor(selectedDay);
    $('closeDaySummary').textContent=formatDate(selectedDay)+' · '+t.list.length+' รายการ · คงเหลือ '+money(t.net)+' หลังปิดต้องเปิดวันพร้อมระบุเหตุผลก่อนแก้ไข';
    $('closeDayDialog').showModal();
  });
  $('cancelCloseDay').addEventListener('click',()=>$('closeDayDialog').close());
  $('confirmCloseDay').addEventListener('click',async()=>{
    const date=selectedDay;if(!date || isClosed(date))return;
    await mutate(db=>db.closeDay(date),state=>{setDayState(state);$('closeDayDialog').close();message('ปิดร้านวันที่ '+formatDate(date)+' แล้ว');});
  });
  setInterval(()=>{
    const current=dateKey(new Date());
    if(current!==today){const old=today;today=current;if(!editing && $('date').value===old){$('date').value=today;customers();depositOptions();}$('todayLabel').textContent='ภาพรวมรายรับ · '+formatDate(today);paint();}
  },15000);
  $('withdraw').addEventListener('click',()=>begin('withdrawal'));
  $('withdrawMode').addEventListener('click',()=>begin('withdrawal'));
  $('depositMode').addEventListener('click',()=>begin('deposit'));
  $('incomeMode').addEventListener('click',()=>begin('income'));
  $('date').addEventListener('change',()=>{customers(editing?Number($('customer').value):undefined);depositOptions();controls();});
  $('month').addEventListener('change',()=>{if(!$('month').value)$('month').value=today.slice(0,7);paint();});
  $('cancel').addEventListener('click',()=>{reset();controls();});
  $('entryForm').addEventListener('submit',async event=>{
    event.preventDefault();if(!writable || busy || !$('entryForm').reportValidity())return;
    const previous=editing?records.find(r=>r.id===editing):null;
    const record={id:editing||(globalThis.crypto?.randomUUID?.() || Date.now()+'-'+Math.random().toString(36).slice(2)),date:$('date').value,kind:mode,customer:mode==='withdrawal'?1:Number($('customer').value),service:previous?.service || (mode==='withdrawal'?'เบิกเงิน':mode==='deposit'?'มัดจำ':'รายรับ'),cents:Math.round(Number($('price').value)*100),note:previous?.note || '',deposit_id:mode==='income'?($('depositLink').value||null):null};
    if(isClosed(record.date) || (previous && isClosed(previous.date))){message('วันนี้ปิดร้านแล้ว ไม่สามารถเปลี่ยนรายการได้',true);return;}
    const deposit=record.deposit_id?records.find(r=>r.id===record.deposit_id):null;
    if(record.deposit_id && (!deposit || !isDeposit(deposit) || deposit.date>record.date || deposit.cents>record.cents || records.some(r=>r.id!==record.id && r.deposit_id===deposit.id))){message('กรุณาตรวจสอบมัดจำและยอดค่าบริการเต็ม',true);return;}
    if(!validRecords([record])){message('กรุณาตรวจสอบวันที่ ลูกค้า และราคา',true);return;}
    await mutate(db=>db.save(record,previous),saved=>{
      records=previous?records.map(r=>r.id===saved.id?saved:r):[...records,saved];
      reset();$('date').value=saved.date;customers();depositOptions();$('month').value=saved.date.slice(0,7);message('บันทึกลงฐานข้อมูลแล้ว · '+money(cash(saved)));
    });
  });
  $('rows').addEventListener('click', event => {
    if(!writable || busy)return;
    const dayButton=event.target.closest('button[data-day]');if(dayButton){openDay(dayButton.dataset.day);return;}
    const button = event.target.closest('button[data-id]'); if (!button) return; const r = records.find(r => r.id === button.dataset.id); if(!r)return;
    if(button.dataset.action==='settle'){openSettlement(r);return;}
    if(isClosed(r.date))return;
    if (button.dataset.action === 'edit') { editing = r.id; setMode(r.kind||'income'); $('date').value = r.date; customers(r.customer); depositOptions(r.deposit_id); $('price').value = (r.cents / 100).toFixed(2); paymentPreview(); $('formTitle').textContent = isWithdrawal(r)?'แก้ไขการเบิกเงิน':'แก้ไขรายรับ'; $('save').textContent = 'บันทึกการแก้ไข'; $('cancel').hidden = false; controls(); $('date').focus(); }
    else { deleting = r.id; $('deleteSummary').textContent = formatDate(r.date) + (isWithdrawal(r)?' · เบิกเงิน':' · ลูกค้าคนที่ '+r.customer) + ' · ' + money(r.cents); $('deleteDialog').showModal(); }
  });

  $('keep').addEventListener('click',()=>$('deleteDialog').close());
  $('confirmDelete').addEventListener('click',async()=>{
    const record=records.find(r=>r.id===deleting);if(!record || isClosed(record.date))return;
    await mutate(db=>db.remove(record),()=>{records=records.filter(r=>r.id!==record.id);if(editing===record.id)reset();$('deleteDialog').close();message('ลบรายการจากฐานข้อมูลแล้ว');});
  });
  $('backup').addEventListener('click',()=>{
    if(!writable||busy||!window.accountingAuthorized?.())return;
    const blob=new Blob([JSON.stringify({version:3,exportedAt:new Date().toISOString(),records},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='97pueansao-income-'+today+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  async function importRecords(data){
    if(!validRecords(data)){message('ข้อมูลนำเข้าไม่ถูกต้อง กรุณาเลือกไฟล์สำรองจากระบบนี้',true);return;}
    await mutate(async db=>{const count=await db.import(data);const loaded=await db.load();if(!validRecords(loaded))throw new Error('invalid');return {count,loaded};},result=>{
      records=result.loaded;message('นำเข้าเพิ่ม '+result.count+' รายการในฐานข้อมูลแล้ว (ข้ามรหัสรายการที่มีอยู่)');localNotice();
    });
  }
  $('import').addEventListener('change',async event=>{
    const file=event.target.files[0],token=epoch;if(!file)return;
    try{if(file.size>20000000)throw new Error();const data=JSON.parse(await file.text());if(token!==epoch)return;if(![1,2,3].includes(data.version))throw new Error();await importRecords(data.records);}
    catch{if(token===epoch)message('นำเข้าไม่สำเร็จ กรุณาเลือกไฟล์สำรอง JSON ที่ถูกต้อง',true);}finally{event.target.value='';}
  });
  $('migrate').addEventListener('click',async()=>{
    try{const data=JSON.parse(localStorage.getItem(KEY)||'[]');await importRecords(data);}
    catch{message('อ่านข้อมูลเดิมไม่ได้ ข้อมูลเดิมยังเก็บไว้ กรุณานำเข้าไฟล์สำรองแทน',true);}
  });
})();
