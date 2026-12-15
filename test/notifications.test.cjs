const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{createHmac}=require('node:crypto')
const {Notifications,card,signed,webhook}=require('../src/notifications.cjs'),{LoginHealth}=require('../src/login-health.cjs')
const hook='https://open.feishu.cn/open-apis/bot/v2/hook/00000000-0000-0000-0000-000000000000'
const crypto={available:async()=>true,encrypt:async s=>Buffer.from(s).toString('base64'),decrypt:async s=>Buffer.from(s,'base64').toString()}
function setup(t,extra={}){const db=new DatabaseSync(':memory:');t.after(()=>db.close());let clock=1000000,calls=[]
  const n=new Notifications(db,{crypto,now:()=>clock,request:async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({code:0})}},...extra})
  return {db,n,calls,advance:ms=>clock+=ms}}
const enable=n=>n.save({enabled:true,feishu:true,webhook:hook,signingSecret:'test-secret'})
test('optional notifications start disabled and credential status never reveals saved values',async t=>{
  const x=setup(t);assert.equal(x.n.enqueue({kind:'test'},'off'),false);await x.n.flush();assert.equal(x.calls.length,0)
  await enable(x.n)
  const raw=x.db.prepare('SELECT * FROM notice_settings').get()
  assert(!raw.credentials.includes(hook));assert(!JSON.stringify(x.n.status()).includes('test-secret'));assert(!JSON.stringify(x.n.status()).includes(hook))
  await x.n.save({enabled:false});assert.equal(x.n.config().enabled,false)
  await x.n.save({clearCredentials:true});assert.equal(x.n.status().configured,false)
})
test('webhooks reject foreign hosts, redirects, credentials and query strings',()=>{
  assert.equal(webhook(hook),hook)
  for(const bad of ['http://open.feishu.cn/open-apis/bot/v2/hook/x','https://example.com/path',hook+'?token=x',hook+'#x','https://user:pass@open.feishu.cn/open-apis/bot/v2/hook/00000000-0000-0000-0000-000000000000'])assert.throws(()=>webhook(bad))
})
test('Feishu signatures follow timestamp-key HMAC and card payload excludes raw task data',()=>{
  const body=card([{kind:'ready',platform:'douyin',accountId:'account',jobId:'job',title:'private',error:'secret-cookie'}],123000)
  assert.equal(body.msg_type,'interactive');assert.equal(body.card.schema,'2.0')
  const payload=signed(body,'secret',123000)
  assert.equal(payload.sign,createHmac('sha256','123\nsecret').update('').digest('base64'))
  assert(!JSON.stringify(payload).includes('private'));assert(!JSON.stringify(payload).includes('secret-cookie'))
})
test('batch sends are persisted before dispatch, deduplicated and limited across failures',async t=>{
  let x; x=setup(t,{request:async()=>{assert.equal(x.db.prepare('SELECT status FROM notice_attempts').get().status,'sending');return {ok:true,json:async()=>({code:0})}}})
  await enable(x.n);assert(x.n.enqueue({kind:'test'},'one'));assert.equal(x.n.enqueue({kind:'test'},'one'),false)
  await x.n.flush();assert.equal(x.n.status().recent[0].status,'sent')
  x.n.enqueue({kind:'test'},'two');await x.n.flush();assert.equal(x.n.status().recent.length,1)
  x.advance(60000);await x.n.flush();assert.equal(x.n.status().recent.length,2)
  await x.n.save({enabled:false});await x.n.save({enabled:true});assert.equal(x.n.status().queued,0)
})
test('business rejection and lost replies never fall back or automatically retry',async t=>{
  const x=setup(t,{request:async()=>({ok:true,json:async()=>({code:19021})})});await enable(x.n);x.n.enqueue({kind:'test'},'rejected');await x.n.flush();assert.equal(x.n.status().recent[0].status,'rejected')
  x.advance(60000);x.n.request=async()=>{throw Error('URL '+hook+' Cookie=private')};x.n.enqueue({kind:'test'},'unknown');await x.n.flush();assert.equal(x.n.status().recent[0].status,'unknown')
  x.advance(60000);await x.n.flush();assert.equal(x.n.status().recent.length,2);assert(!JSON.stringify(x.n.status()).includes('Cookie'))
})
test('hung response bodies are bounded and restarting a sending batch preserves unknown results',async t=>{
  const x=setup(t,{timeoutMs:10,request:async()=>({ok:true,json:()=>new Promise(()=>{})})});await enable(x.n);x.n.enqueue({kind:'test'},'hang');await x.n.flush();assert.equal(x.n.status().recent[0].status,'unknown')
  x.db.prepare("UPDATE notice_attempts SET status='sending'").run();new Notifications(x.db,{crypto});assert.equal(x.n.status().recent[0].status,'unknown')
})
test('job notifications distinguish ready, manual registration and verified publication; stale events are dropped',async t=>{
  const x=setup(t,{isCurrent:e=>e.kind!=='failed'});await enable(x.n)
  const j={id:'job',accountId:'a',platform:'douyin',videoId:'clip',created:1000001,status:'queued'}
  x.n.watchJobs([j]);x.n.watchJobs([{...j,status:'waiting'}],{job:{phase:'working'}})
  assert.equal(x.n.status().queued,0)
  x.n.watchJobs([{...j,status:'waiting'}],{job:{phase:'ready'}});x.n.watchJobs([{...j,status:'waiting'}],{job:{phase:'ready'}})
  assert.equal(x.n.status().queued,1)
  x.n.enqueue({kind:'failed'},'stale');await x.n.flush()
  assert.equal(x.db.prepare("SELECT count(*) n FROM notice_events WHERE feishu='stale'").get().n,1)
  assert(!JSON.stringify(card([{kind:'recorded'}])).includes('平台已回读发表记录'))
})
test('login health reports live outcomes, skips busy accounts and never stores raw failures',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('CREATE TABLE accounts(id,platform,name,identity,archived DEFAULT 0); INSERT INTO accounts(id) VALUES (\'good\'),(\'wrong\'),(\'bad\'),(\'busy\'); UPDATE accounts SET identity=id')
  let attention=0,probes=0
  const h=new LoginHealth(db,{busy:a=>a.id==='busy',probe:async a=>{probes++;if(a.id==='bad')throw Error('private token');return a.id==='good'?'verified':'mismatch'},attention:()=>attention++})
  h.start(['good','wrong','bad','busy']);await h.promise
  const values=Object.fromEntries(h.status().accounts.map(a=>[a.id,a.status]))
  assert.deepEqual(values,{good:'verified',wrong:'mismatch',bad:'unavailable',busy:'busy'});assert.equal(probes,3);assert.equal(attention,2)
  assert(!JSON.stringify(h.status()).includes('private token'))
})
test('login health timeout and cancellation cannot mark late identity replies healthy',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec("CREATE TABLE accounts(id,platform,name,identity,archived DEFAULT 0); INSERT INTO accounts(id,identity) VALUES ('a','owner')")
  let resolve
  const h=new LoginHealth(db,{timeoutMs:10,probe:()=>new Promise(r=>resolve=r)})
  h.start(['a']);await h.promise;resolve('verified');await Promise.resolve();assert.equal(h.status().accounts[0].status,'unavailable')
  h.start(['a']);h.cancel();await h.promise;assert.equal(h.status().accounts[0].status,'unavailable')
})
test('per-channel hourly cap keeps excess messages queued rather than sending a burst',async t=>{
  const x=setup(t);await enable(x.n)
  for(let i=0;i<11;i++){x.n.enqueue({kind:'test'},'hour-'+i);await x.n.flush();x.advance(60000)}
  assert.equal(x.calls.length,10);assert.equal(x.n.status().queued,1)
  x.advance(3600000);await x.n.flush();assert.equal(x.calls.length,10,'old reminders expire instead of replaying late')
})
test('startup health defaults on, runs once per launch even after a recent check, stays silent and remembers opt-out',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec("CREATE TABLE accounts(id,platform,name,identity,archived DEFAULT 0); INSERT INTO accounts(id,identity) VALUES('a','owner')")
  let probes=0,notices=0,events=0
  const options={probe:async()=>{probes++;return 'login_required'},attention:()=>notices++,changed:()=>events++}
  const first=new LoginHealth(db,options);assert.equal(first.status().startupEnabled,true);first.startup(['a']);await first.promise
  first.startup(['a']);assert.equal(probes,1);assert.equal(notices,0);assert.ok(events>=2)
  const second=new LoginHealth(db,options);second.startup(['a']);await second.promise;assert.equal(probes,2,'a fresh launch checks even if lastRun is recent')
  second.saveStartup(false);const disabled=new LoginHealth(db,options);disabled.startup(['a']);assert.equal(disabled.status().startupEnabled,false);assert.equal(probes,2)
  disabled.saveStartup(true);assert.equal(disabled.status().startupEnabled,true)
})
