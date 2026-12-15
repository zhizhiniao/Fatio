const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const script=fs.readFileSync(require('node:path').resolve('ui/readonly/fatio-widget.js'),'utf8')
async function fixture(mode,cache=new Map()){
 const keys=new Map([['fatio.readonly.base','http://127.0.0.1:47831'],['fatio.readonly.widget','x'.repeat(43)]]),texts=[];let request,set=false
 class Request{
  constructor(url){this.url=url;request=this}
  async loadJSON(){if(mode==='unauthorized'){this.response={statusCode:401};throw Error('401')}if(mode==='offline')throw Error('offline');this.response={statusCode:200};return {schema:1,followers:{value:null,known:0,total:2},accounts:2,works:3,pending:1,exported_at:1700000000000,stale:true,metrics_stale:true}}
 }
 class ListWidget{setPadding(){}addSpacer(){}addText(t){texts.push(t);return {}}}
 const fm={cacheDirectory:()=>'/cache',joinPath:(a,b)=>a+'/'+b,writeString:(p,s)=>cache.set(p,s),readString:p=>{if(!cache.has(p))throw Error('missing');return cache.get(p)},fileExists:p=>cache.has(p),remove:p=>cache.delete(p)}
 await vm.runInNewContext('(async()=>{'+script+'})()',{FileManager:{local:()=>fm},Keychain:{contains:k=>keys.has(k),get:k=>keys.get(k),set:(k,v)=>keys.set(k,v),remove:k=>keys.delete(k)},config:{runsInApp:false},Request,ListWidget,Color:class{},Font:{systemFont:()=>({})},Script:{setWidget:()=>set=true,complete:()=>{}},Date})
 return {keys,texts,request,set,cache}
}
test('M12 Scriptable requests only the widget scope in a header, blocks redirects and preserves unknown counts',async()=>{
 const r=await fixture('ok');assert.equal(r.set,true);assert.match(r.request.url,/\/api\/widget$/);assert.doesNotMatch(r.request.url,/xxxxx/)
 assert.equal(r.request.headers.Authorization,'Bearer '+'x'.repeat(43));assert.equal(r.request.onRedirect(),null)
 assert.ok(r.texts.some(t=>t.includes('粉丝合计 —')));assert.ok(r.texts.some(t=>t.includes('时间待核对')))
})
test('M12 Scriptable offline cache keeps the original snapshot date and is purged on revoked credentials',async()=>{
 const first=await fixture('ok'),offline=await fixture('offline',first.cache)
 assert.ok(offline.texts.some(t=>t.includes('离线缓存')));assert.ok(offline.texts.some(t=>t.includes('2023')))
 const denied=await fixture('unauthorized',first.cache);assert.equal(denied.cache.size,0);assert.equal(denied.keys.has('fatio.readonly.widget'),false);assert.ok(denied.texts.some(t=>t.includes('已失效')))
})
