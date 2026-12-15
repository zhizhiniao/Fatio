const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{accountSession}=require('../src/account-session.cjs')
test('background-first sessions deny external application requests before any tab opens, preserving partition identity',()=>{
 const profiles=new Map(),order=[];const session={fromPartition(key){order.push('get:'+key);if(!profiles.has(key))profiles.set(key,{setPermissionRequestHandler(fn){this.request=fn;order.push('request')},setPermissionCheckHandler(fn){this.check=fn;order.push('check')}});return profiles.get(key)}}
 const reader=accountSession(session,'persist:ja-one');assert.equal(reader.check(null,'openExternal'),false);let allowed;reader.request(null,'openExternal',v=>allowed=v);assert.equal(allowed,false);assert.deepEqual(order,['get:persist:ja-one','request','check']);assert.equal(accountSession(session,'persist:ja-one'),reader);assert.notEqual(accountSession(session,'persist:ja-two'),reader);assert(!order.includes('loadURL'))
})
test('all Electron account session paths use the shared policy, including hidden startup and data readers',()=>{
 for(const file of ['src/main.cjs','src/account-tabs.cjs']){const code=fs.readFileSync(file,'utf8');assert.doesNotMatch(code,/session\.fromPartition\(/,file);assert.match(code,/accountSession\(session,/)}
 const main=fs.readFileSync('src/main.cjs','utf8');assert.match(main,/async function probeLogin[\s\S]*?session:accountSession\(session,/);assert.match(main,/async function withCreator[\s\S]*?session: accountSession\(session,/)
})
