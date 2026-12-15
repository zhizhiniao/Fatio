const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {Store}=require('../src/store.cjs'),{DatabaseSync}=require('node:sqlite'),{publicCatalog}=require('../src/catalog.cjs')
test('legacy database keeps identity, grouping and login metadata while adding persistent tags',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fatio-account-tags-')),file=path.join(dir,'studio.sqlite')
  let db=new DatabaseSync(file)
  db.exec("CREATE TABLE accounts(id TEXT PRIMARY KEY,platform TEXT,name TEXT,identity TEXT,mode TEXT,remoteId TEXT,secret TEXT,archived INTEGER DEFAULT 0,groupName TEXT DEFAULT '')")
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?,?,?,?,?)').run('a','douyin','同名账号','original','web','remote','secret',0,'既有分组');db.close()
  let s=new Store(file)
  try{assert.deepEqual(s.account('a').tags,[]);s.describe('a','主号','既有分组',[' 主号 ','品牌','主号']);assert.equal(s.account('a').identity,'original');assert.equal(s.secret('a'),'secret');s.db.close();s=new Store(file);assert.deepEqual(s.snapshot().accounts[0].tags,['主号','品牌']);s.describe('a','改备注','既有分组');assert.deepEqual(s.account('a').tags,['主号','品牌']);assert.equal(s.account('a').groupName,'既有分组')}
  finally{s.db.close();fs.rmSync(dir,{recursive:true,force:true})}
})
test('invalid tags do not partially create or modify accounts; archived accounts remain protected',()=>{
  const s=new Store(':memory:')
  try{const raw={platform:'xhs',name:'主号',identity:'one',mode:'web'};assert.throws(()=>s.addAccount({...raw,tags:['x'.repeat(21)]}),/标签/);assert.equal(s.snapshot().accounts.length,0);const a=s.addAccount({...raw,tags:['主号','品牌']});for(const tags of [null,'主号',Array(9).fill('主号'),[''],[3],['x'.repeat(21)]]){if(tags===null)continue;assert.throws(()=>s.describe(a.id,'改变','',tags),/标签/);assert.equal(s.account(a.id).name,'主号')}s.archive(a.id);assert.throws(()=>s.describe(a.id,'改变','',[]),/不可修改/)}finally{s.db.close()}
})
test('every supported platform has a domestic or overseas category',()=>{
  const catalog=publicCatalog();assert.deepEqual(Object.keys(catalog).filter(p=>catalog[p].region==='overseas').sort(),['instagram','tiktok','x','youtube']);for(const p of ['douyin','xhs','kuaishou','bilibili','wechat','channels','xiaobot','weibo','zhihu','toutiao'])assert.equal(catalog[p].region,'domestic',p)
})
