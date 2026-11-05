const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
class Element {
  constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.value='';this.dataset={};this.style={};this.classList={toggle(){}};}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  add(o){this.children.push(o)}
  get options(){return this.children}
  addEventListener(type,fn){this.listeners[type]=fn}
  async fire(type,event={}){return this.listeners[type]?.({preventDefault(){},...event})}
  setAttribute(){} closest(){return this.label ||= new Element('label')}
  querySelectorAll(tag){return this.children.flatMap(c=>[...(c.tagName===tag?[c]:[]),...c.querySelectorAll(tag)])}
  reportValidity(){return true} focus(){} showModal(){this.open=true} close(){this.open=false}
  reset(){for(const id of ['price','depositLink']) els[id].value=''}
}
const html=fs.readFileSync('accounting.html','utf8'),ids=[...html.matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size,'unique HTML IDs');
const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const record=(id,date,cents,kind='income',customer=1)=>({id,date,cents,kind,customer,service:'legacy',note:'',version:1,deposit_id:null});
let rows=[record('old',today.slice(0,7)+'-01',10000)], closed=[],saves=0,reopens=0;
const expiry=new Date(new Date(today+'T00:00:00+07:00').getTime()+86400000).toISOString();
const store={load:async()=>rows,closedDays:async()=>closed,save:async (r,previous)=>{saves++;const saved={...r,version:(previous?.version||0)+1};rows=previous?rows.map(x=>x.id===r.id?saved:x):[...rows,saved];return saved},remove:async r=>{rows=rows.filter(x=>x.id!==r.id)},closeDay:async d=>{const state={date:d,reopened_until:null,reopen_reason:null};closed=[...closed.filter(x=>x.date!==d),state];return state},reopenDay:async (d,reason)=>{reopens++;const state={date:d,reopened_until:expiry,reopen_reason:reason};closed=[...closed.filter(x=>x.date!==d),state];return state},history:async()=>[{id:1,action:'UPDATE',actor_id:'owner',actor_email:'owner@example.com',date:today,changed_at:today+'T12:00:00+07:00',reason:'Correct amount',before_data:record('audit',today,50000),after_data:record('audit',today,55000)}]};
let tick;
const context={document:{getElementById:id=>{assert.ok(els[id],`missing element ${id}`);return els[id]},createElement:tag=>new Element(tag)},Option:function(text,value){const o=new Element('option');o.textContent=text;o.value=value;return o},Intl,Date,console,setInterval(fn){tick=fn},setTimeout(){},localStorage:{getItem(){return null}},crypto:require('crypto').webcrypto};context.window=context;context.accountingAuthorized=()=>true;context.createAccountingStore=()=>store;
(async()=>{
vm.runInNewContext(fs.readFileSync('accounting.js','utf8'),context);
await context.accountingSetUser({}, {id:'owner'});
assert.equal(els.customer.value,today.endsWith('-01')?2:1);
assert.equal(els.rows.children.length,1,'only dates with records appear');
els.month.value='1900-01';await els.month.fire('change');
assert.equal(els.rows.children[0].tagName,'p','empty month shows a message without day dropdowns');
els.month.value=today.slice(0,7);await els.month.fire('change');
const firstDay=els.rows.children[0];
assert.equal(firstDay.tagName,'details');assert.equal(firstDay.open,false,'days start collapsed');
assert.equal(firstDay.children[0].tagName,'summary');
firstDay.open=true;await firstDay.fire('toggle');
await els.depositMode.fire('click');els.price.value='100';await els.entryForm.fire('submit');
assert.equal(rows.at(-1).kind,'deposit');assert.equal(els.customer.value,today.endsWith('-01')?2:1,'deposit does not advance service customer');
assert.equal(els.rows.children[0].open,true,'expanded day survives saving');
const currentDay=els.rows.children.find(d=>d.dataset.date===today);
assert.ok(currentDay.children[0].children[1].children[0].textContent.includes(today.endsWith('-01')?'200':'100'),'day summary includes deposit');
const deposit=rows.at(-1);
const settleButton=currentDay.querySelectorAll('button').find(b=>b.dataset.id===deposit.id && b.dataset.action==='settle');
assert.ok(settleButton,'unused deposit has a settlement button');
const clickRecord=button=>els.rows.fire('click',{target:{closest:selector=>selector==='button[data-id]'?button:null}});
await clickRecord(settleButton);assert.equal(els.settleDialog.open,true);
const beforeCancel=saves;await els.cancelSettle.fire('click');assert.equal(saves,beforeCancel,'cancel does not save');
await clickRecord(settleButton);els.settleTotal.value='50';await els.settleTotal.fire('input');await els.settleForm.fire('submit');assert.equal(saves,beforeCancel,'reject total below deposit');
els.settleTotal.value='500';await els.settleTotal.fire('input');assert.ok(els.settlePreview.textContent.includes('400'),'preview deducts deposit');
const pendingPayment=els.settleForm.fire('submit');await els.settleForm.fire('submit');await pendingPayment;
assert.equal(saves,beforeCancel+1,'double submission creates one receipt');assert.equal(els.settleDialog.open,false);
assert.equal(rows.at(-1).date,today,'settlement recorded on arrival date');
assert.equal(rows.at(-1).customer,today.endsWith('-01')?2:1,'settlement follows service receipts only');
assert.ok(!els.rows.querySelectorAll('button').some(b=>b.dataset.id===deposit.id && b.dataset.action==='settle'),'used deposit cannot be settled again');
assert.equal(rows.at(-1).deposit_id,deposit.id);assert.ok(els.todayTotal.textContent.includes(today.endsWith('-01')?'600':'500'),'deposit counted once');
assert.equal(els.depositLink.options.length,1,'redeemed deposit unavailable');
const dailySection=els.rows.children.find(d=>d.dataset.date===today);
const detailBody=dailySection.children[1].children[1].children[0].children[1];
assert.equal(detailBody.children.length,today.endsWith('-01')?3:2,'expanded day lists its own transactions');
assert.ok(dailySection.children[0].children[1].children[0].textContent.includes(today.endsWith('-01')?'600':'500'),'day total avoids double counting');
const viewButton=dailySection.children[1].children[0].children[1];
await els.rows.fire('click',{target:{closest:selector=>selector==='button[data-day]'?viewButton:null}});assert.equal(els.dayDialog.open,true);assert.equal(els.dayRows.children.length,today.endsWith('-01')?3:2);
await els.closeDay.fire('click');await els.confirmCloseDay.fire('click');assert.equal(els.save.disabled,true);
const closedSection=els.rows.children.find(d=>d.dataset.date===today);
for(const button of closedSection.querySelectorAll('button'))assert.equal(button.disabled,!!button.dataset.id,'closed day can still be viewed while edits stay disabled');
const before=saves;els.price.value='20';await els.entryForm.fire('submit');assert.equal(saves,before,'closed day rejects submit');
assert.equal(els.rows.children[0].children[0].children[0].children[0].textContent,new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'2-digit',timeZone:'Asia/Bangkok'}).format(new Date(today.slice(0,7)+'-01T12:00:00+07:00')),'day 1 first');
assert.equal(els.rows.children.length,new Set(rows.map(r=>r.date)).size,'empty dates stay hidden after saving');
await els.reopenDay.fire('click');assert.equal(els.reopenDialog.open,true);
els.reopenReason.value='  ';await els.reopenForm.fire('submit');assert.equal(reopens,0,'reason required');
els.reopenReason.value='Correct amount';await els.reopenForm.fire('submit');assert.equal(reopens,1);
assert.equal(els.save.disabled,false,'reopen enables saving');assert.equal(els.date.value,today);
const editableDay=els.rows.children.find(d=>d.dataset.date===today);
const editButton=editableDay.querySelectorAll('button').find(b=>b.dataset.id===rows.at(-1).id && b.dataset.action==='edit');
await els.rows.fire('click',{target:{closest:selector=>selector==='button[data-id]'?editButton:null}});
els.price.value='550';await els.entryForm.fire('submit');assert.equal(rows.find(r=>r.id===editButton.dataset.id).cents,55000,'reopened entry can be edited');
els.price.value='25';await els.entryForm.fire('submit');const added=rows.at(-1);
const deleteButton=els.rows.children.find(d=>d.dataset.date===today).querySelectorAll('button').find(b=>b.dataset.id===added.id && b.dataset.action==='delete');
await els.rows.fire('click',{target:{closest:selector=>selector==='button[data-id]'?deleteButton:null}});await els.confirmDelete.fire('click');assert.ok(!rows.some(r=>r.id===added.id),'reopened entry can be deleted');
await els.viewToday.fire('click');await els.loadHistory.fire('click');assert.equal(els.auditRows.children.length,1);assert.ok(els.auditRows.children[0].children[1].textContent.includes('owner@example.com'),'audit actor shown');assert.ok(els.auditRows.children[0].children[2].textContent.includes('Correct amount'),'audit reason shown');
await els.closeDay.fire('click');await els.confirmCloseDay.fire('click');assert.equal(els.save.disabled,true,'reclose locks reopened day');
// Leave a reopening active, then cross Bangkok midnight: the exception must expire.
await els.reopenDay.fire('click');els.reopenReason.value='Another correction';await els.reopenForm.fire('submit');assert.equal(els.save.disabled,false);

const NativeDate=Date, nextTime=new Date(today+'T12:00:00+07:00').getTime()+86400000;
context.Date=class extends NativeDate { constructor(...args){super(...(args.length?args:[nextTime]))} static now(){return nextTime} };
tick();
els.date.value=today;await els.date.fire('change');assert.equal(els.save.disabled,true,'automatic midnight close');
const beforeAuto=saves;await els.entryForm.fire('submit');assert.equal(saves,beforeAuto,'automatic closed day rejects writes');
// A booking deposit can be settled today even when its original day is closed.
const arrival=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new context.Date());
rows=[record('past-deposit',today,10000,'deposit'),record('arrival-customer',arrival,10000)];closed=[];
await context.accountingSetUser({}, {id:'arrival-owner'});
els.month.value=today.slice(0,7);await els.month.fire('change');
const pastButton=els.rows.querySelectorAll('button').find(b=>b.dataset.id==='past-deposit' && b.dataset.action==='settle');
assert.equal(pastButton.disabled,false,'closed booking day permits settlement on open arrival day');
await clickRecord(pastButton);els.settleTotal.value='100';await els.settleForm.fire('submit');
assert.equal(rows.at(-1).date,arrival);assert.equal(rows.at(-1).customer,2,'use next customer number on arrival day');assert.equal(rows.at(-1).cents,10000,'fully prepaid service accepted');
assert.ok(els.todayTotal.textContent.includes('100'),'fully prepaid settlement adds zero cash today');
rows=[...rows,record('pending-deposit',today,10000,'deposit',2)];
await context.accountingSetUser({}, {id:'closed-arrival-owner'});
await els.viewToday.fire('click');await els.closeDay.fire('click');await els.confirmCloseDay.fire('click');
els.month.value=today.slice(0,7);await els.month.fire('change');
const blockedPayment=els.rows.querySelectorAll('button').find(b=>b.dataset.id==='pending-deposit' && b.dataset.action==='settle');assert.equal(blockedPayment.disabled,true,'closed arrival day prevents settlement');
await clickRecord(blockedPayment);assert.equal(els.settleDialog.open,false,'closed day cannot open payment');
rows=[record('same-day-deposit',arrival,10000,'deposit'),record('another-booking',arrival,10000,'deposit',99)];closed=[];
await context.accountingSetUser({}, {id:'same-day-owner'});
assert.equal(els.customer.value,1,'bookings do not consume customer numbers');
const firstArrival=els.rows.querySelectorAll('button').find(b=>b.dataset.id==='same-day-deposit' && b.dataset.action==='settle');
await clickRecord(firstArrival);els.settleTotal.value='500';await els.settleForm.fire('submit');
assert.equal(rows.at(-1).customer,1,'first arriving customer remains customer 1 after deposit');
assert.equal(els.customer.value,2,'advance only after first service receipt');
await els.incomeMode.fire('click');els.price.value='200';await els.entryForm.fire('submit');
assert.equal(rows.at(-1).customer,2,'next walk-in is customer 2');
console.log('PASS: reopen reason, edit/add/delete, audit display, reclose and reopen expiry, daily dropdowns, day totals, expanded state, read-only day viewing, automatic midnight close, IDs, customer sequence, deposit settlement, no double counting, daily details, close-day lock, ascending dates');
})().catch(e=>{console.error(e);process.exitCode=1});
