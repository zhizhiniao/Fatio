const {test}=require('node:test'),{DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict'),{readTrends}=require('../src/data-trends.cjs')
function checkAggregation(){
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE native_works(id TEXT,accountId TEXT);CREATE TABLE native_samples(workId TEXT,time INTEGER,metrics TEXT);CREATE TABLE follower_samples(accountId TEXT,time INTEGER,followers INTEGER);CREATE TABLE follower_daily(accountId TEXT,day TEXT,change INTEGER)')
 const time=(day,h=12)=>new Date(2026,10,day,h).getTime(),now=time(18),accounts=[{id:'a',platform:'xhs'},{id:'b',platform:'wechat'}]
 db.prepare('INSERT INTO native_works VALUES(?,?)').run('w','a')
 const insert=db.prepare('INSERT INTO native_samples VALUES(?,?,?)')
 insert.run('w',time(16),JSON.stringify({views:100,likes:10,comments:0}))
 insert.run('w',time(17,20),JSON.stringify({views:130,likes:15,comments:1,_times:{likes:time(16)}}))
 insert.run('w',time(18,10),JSON.stringify({views:160,likes:20,comments:1}))
 insert.run('w',time(18,11),JSON.stringify({views:160,likes:20,comments:1}))
 for(const [day,h,value] of [[16,12,10],[17,20,12],[18,10,13]])db.prepare('INSERT INTO follower_samples VALUES(?,?,?)').run('a',time(day,h),value)
 db.prepare('INSERT INTO follower_daily VALUES(?,?,?)').run('a','2026-11-17',5)
 db.prepare('INSERT INTO follower_daily VALUES(?,?,?)').run('b','2026-11-18',4)
 const t=readTrends(db,accounts,now).ranges,index=t.week.buckets.findIndex(b=>b.key==='2026-11-17'),last=t.week.buckets.length-1
 assert.equal(t.week.accounts.a.metrics.followers[index],5,'official daily must replace sampled count')
 assert.equal(t.week.accounts.a.metrics.followers[last],1)
 assert.equal(t.week.accounts.a.metrics.likes[index],null,'stale field must not be counted')
 assert.equal(t.week.accounts.a.metrics.likes[last],10,'next fresh value uses last fresh baseline')
 assert.equal(t.week.accounts.b.metrics.followers[last],4)
 assert.ok(t.day.accounts.b.metrics.followers.every(v=>v===null),'daily reports must not be fabricated into hourly data')
 assert.equal(t.day.accounts.a.metrics.views.reduce((s,v)=>s+(v??0),0),30,'change requires two readings within the selected period')
 assert.ok(t.day.accounts.a.metrics.views.includes(0),'observed zero is preserved')
 assert.equal(t.half.accounts.a.metrics.followers.at(-1),6)
 assert.ok(t.half.accounts.a.metrics.views.slice(0,-1).every(v=>v===null),'missing months remain null')
 assert.deepEqual(Object.values(t).map(r=>r.buckets.length),[24,7,30,6]);db.close()
 return {officialDailyOverridesSamples:true,noFabricatedHourlyReports:true,staleFieldsIgnored:true,observedZeroPreserved:true,missingMonthsPreserved:true}
}

test('trend ranges preserve period baselines, daily priority, stale fields, zeros and missing months',checkAggregation)
