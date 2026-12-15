const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path')
const data=require('../src/conversion-data.cjs'),{Conversions}=require('../src/conversions.cjs'),{Store}=require('../src/store.cjs'),{feed}=require('./fixtures/conversion.cjs')
test('M13 no data is unknown, while an explicitly covered empty interval can be zero',()=>{
 assert.equal(data.report(null).state,'unconnected');const raw=feed();raw.events=[]
 const p=data.report(data.pack(raw)).products[0];assert.equal(p.counts.paid_orders,0);assert.equal(p.money.net_received_minor,0);assert.equal(p.funnel.visit_to_signup,null)
 raw.coverage.stages=[];const unknown=data.report(data.pack(raw)).products[0];assert.equal(unknown.money.gross_minor,null);assert.equal(unknown.counts.signup_records,null)
})
test('M13 counts period records separately from an ordered same-subject visitor cohort',()=>{
 const raw=feed(),snapshot=data.pack(raw),r=data.report(snapshot),p=r.products[0]
 assert.equal(p.funnel.visitors,2);assert.equal(p.funnel.signup_from_visit,1);assert.equal(p.funnel.visit_to_signup,.5);assert.equal(p.funnel.signup_to_paid,1)
 assert.equal(p.money.gross_minor,10000);assert.equal(p.money.refund_minor,2500);assert.equal(p.money.net_received_minor,7500)
 assert.equal(p.channels[0].key,'douyin');assert.equal(p.campaigns[0].key,'test-episode')
 assert.doesNotMatch(JSON.stringify(r),/private-order|aaaaaaaaaaaaaaaa|subject_id|order_id/)
 const incomplete=data.report(snapshot,{from:raw.coverage.from-10000,to:raw.coverage.to});assert.equal(incomplete.period.complete,false);assert.equal(incomplete.products[0].money.gross_minor,null)
})
test('M13 duplicate payment callbacks do not double-count orders and conflicts are rejected',()=>{
 const raw=feed(),paid=raw.events.find(e=>e.type==='order_paid');raw.events.push({...paid,id:'paid-retry'})
 const p=data.report(data.pack(raw)).products[0];assert.equal(p.money.gross_minor,10000);assert.equal(p.counts.paid_orders,1);assert.equal(p.quality.duplicate_payments_ignored,1)
 raw.events.at(-1).amount_minor=10001;assert.throws(()=>data.pack(raw),/付款记录冲突/)
})
test('M13 reconciles partial refunds, permits period-negative net receipts and flags missing payments',()=>{
 const raw=feed(),snap=data.pack(raw),refund=raw.events.find(e=>e.type==='refund')
 const p=data.report(snap,{from:refund.occurred_at,to:raw.coverage.to}).products[0];assert.equal(p.money.gross_minor,0);assert.equal(p.money.net_received_minor,-2500)
 raw.events=raw.events.filter(e=>e.type!=='order_paid');const unknown=data.report(data.pack(raw)).products[0];assert.equal(unknown.money.refund_minor,null);assert.equal(unknown.money.net_received_minor,null);assert.equal(unknown.quality.unreconciled_refunds,1)
})
test('M13 missing paid identities do not erase valid signup rates, and unsupported stages stay unknown',()=>{
 const raw=feed();raw.events.find(e=>e.type==='order_paid').subject_id=null
 const p=data.report(data.pack(raw)).products[0];assert.equal(p.funnel.visit_to_signup,.5);assert.equal(p.funnel.signup_to_paid,null);assert.equal(p.counts.paid_orders,1)
 raw.coverage.stages=raw.coverage.stages.filter(t=>t!=='membership');raw.events=raw.events.filter(e=>e.type!=='membership')
 assert.equal(data.report(data.pack(raw)).products[0].funnel.signup_to_membership,null)
})
test('M13 invalid IDs, monetary units, privacy fields, duplicate events and excessive refunds fail',()=>{
 for(const change of [r=>r.events.push({...r.events[0]}),r=>r.events[0].subject_id='person@example.test',r=>r.events.find(e=>e.type==='order_paid').amount_minor=1.5,r=>r.events.find(e=>e.type==='refund').amount_minor=10001,r=>r.events.find(e=>e.type==='order_paid').currency='USD',r=>r.mode='demo']){const raw=feed();change(raw);assert.throws(()=>data.pack(raw))}
 const snap=data.pack(feed());snap.events[0].occurred_at++;assert.throws(()=>data.validate(snap),/摘要/)
})
test('M13 exact display supports currency-specific precision and link generation is only tagging',()=>{
 const view=require('../ui/conversion-view.js'),snap=data.pack(feed()),link=data.campaignLink(snap,{product_id:'mock-course',channel:'xhs',campaign:'test-episode',content_id:'content-1'})
 assert.equal(new URL(link).searchParams.get('utm_source'),'xhs');assert.equal(new URL(link).searchParams.get('utm_content'),'content-1')
 assert.equal(view.money(-2500,{currency:'CNY',currency_exponent:2}),'CNY -25.00');assert.equal(view.money(9007199254740991,{currency:'JPY',currency_exponent:0}),'JPY 9,007,199,254,740,991')
 const html=view.html(data.report(snap));assert.match(html,/隔离测试数据/);assert.match(html,/来源记录/)
})
test('M13 source snapshots are isolated, encrypted, idempotent and historical events cannot be rewritten',async t=>{
 const s=new Store(':memory:'),dir=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-conversion-'));t.after(async()=>{s.db.close();await fs.rm(dir,{recursive:true,force:true,maxRetries:4})})
 const crypto={available:async()=>true,encrypt:async x=>Buffer.from(x).toString('base64'),decrypt:async x=>Buffer.from(x,'base64').toString()},service=new Conversions(s.db,{crypto}),file=path.join(dir,'feed.json'),raw=feed(),now=Date.now(),snap=data.pack(raw,now)
 assert.equal(service.status().report.state,'unconnected');await fs.writeFile(file,JSON.stringify(snap));await service.save({kind:'file',location:file,enabled:false});await service.pull();await service.pull()
 assert.equal(s.db.prepare('SELECT count(*) n FROM conversion_receipts').get().n,1);assert.equal(s.db.prepare('SELECT count(*) n FROM accounts').get().n,0)
 const changed=structuredClone(raw);changed.events.find(e=>e.type==='order_paid').amount_minor=11000;await fs.writeFile(file,JSON.stringify(data.pack(changed,now+1)))
 await assert.rejects(service.pull(),/改写/);assert.equal(service.report().products[0].money.gross_minor,10000)
 assert.equal(service.report().sync_failed,true);assert.equal(s.db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='external_snapshot'").get().n,0)
})
