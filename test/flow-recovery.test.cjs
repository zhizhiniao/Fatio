'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const source=fs.readFileSync(path.join(__dirname,'../ui/production/topic-flow.js'),'utf8')
const card={radar:'r1',title:'同一个题目',text:'新依据',words:['涨粉内容','节点']}
const receipt={accountId:'acct',workId:'work',workRowId:'row',platform:'douyin',title:card.title,at:500,manuscript:'draft'}
const key=JSON.stringify([receipt.platform,receipt.accountId,receipt.workId])
const item={id:'t1',...card,adopted:true,removed:true,text:'旧依据',angle:'手写角度',ideaPlan:{question:'自己的问题',example:'笔记'}}
function harness({topics=[structuredClone(item)],publications=[],drafts=[{id:'draft',title:card.title,topicIds:['t1'],refs:['ref','t1'],body:'手写稿'}]}={}){
  const data={topics,publications,drafts}
  let saves=0
  const context={crypto,screen:'data',api:{onAnalysisProgress(){}},window:{},document:{addEventListener(){}},
    $:()=>({}),MutationObserver:class{observe(){}},saveProduction(){saves++},
    async flushProduction({apply}){apply();saves++}}
  vm.runInNewContext(source,context)
  return {flow:context.createProductionFlow(data),data,saves:()=>saves}
}
for(const order of ['回执在先','恢复在先','旧版空来源']){
  test('已建稿选题移出后恢复 · '+order,()=>{
    const {flow,data,saves}=harness({publications:order==='旧版空来源'?[{key,draftId:'draft',sources:[]}]:[]})
    if(order==='回执在先')flow.sync([],[receipt])
    assert.equal(flow.radarProgress().has('r1'),false)
    assert.equal(data.topics[0].removed,true)
    assert.equal(flow.addIdea(card),'t1')
    if(order==='恢复在先')flow.sync([],[receipt])
    const count=saves()
    flow.sync([],[receipt,receipt])
    assert.equal(flow.addIdea(card),'t1')
    assert.equal(saves(),count)
    assert.equal(flow.radarProgress().get('r1').stage,'已发布')
    assert.equal(data.publications.length,1)
    assert.equal(data.publications[0].sources.length,1)
    assert.equal(data.publications[0].sources[0].id,'t1')
    assert.equal(data.topics[0].publishedKey,key)
    assert.equal(data.topics[0].text,'新依据')
    assert.throws(()=>flow.removeRadarIdea('r1'),/进入制作/)
  })
}
test('取消并重新采纳只更新依据，保留制作笔记、移出状态、无关选题和手写稿',()=>{
  const {flow,data,saves}=harness({topics:[structuredClone(item),{...item,id:'live',removed:false},{...item,id:'other',radar:'r2'}]})
  assert.equal(flow.updateRadarEvidence(card),true)
  assert.equal(flow.updateRadarEvidence(card),false)
  assert.equal(saves(),1)
  for(const t of data.topics.slice(0,2)){
    assert.equal(t.text,card.text)
    assert.equal(t.angle,item.angle)
    assert.deepEqual(t.ideaPlan,item.ideaPlan)
  }
  assert.equal(data.topics[0].removed,true)
  assert.equal(data.topics[2].text,item.text)
  assert.equal(data.drafts[0].body,'手写稿')
  assert.equal(flow.addIdea(card),'live')
  assert.equal(saves(),1)
})
test('手动撤销不清除恢复的自动回执，也不按同名作品重连',async()=>{
  const {flow,data}=harness({publications:[{key,draftId:'draft',sources:[]}]})
  const external={...receipt,platform:'youtube',manuscript:null,workRowId:'other'}
  flow.sync([],[receipt,external])
  flow.addIdea(card)
  const [{key:other}]=flow.linkChoices()
  await flow.changeLink('t1',other,false)
  await flow.changeLink('t1',other,true)
  await assert.rejects(flow.changeLink('t1',other,true),/手动/)
  flow.sync([],[receipt,external])
  assert.equal(data.topics[0].publishedKey,key)
  assert.equal(data.publications.length,1)
  assert.equal(data.publications[0].sources.length,1)
})
test('明确无选题的历史稿不误认采用过的参考资料',()=>{
  const {flow}=harness({topics:[{...item,removed:false}],drafts:[{id:'draft',title:'保留原稿',topicIds:[],refs:['t1']}]})
  flow.sync([],[receipt])
  assert.equal(flow.publications()[0].sources.length,0)
  assert.equal(flow.radarProgress().get('r1').stage,'制作中')
})
test('从作品选择已有原题，确认前不写入，确认后显示对比和复盘，撤销后无原题可直接复盘',async()=>{
  const work={...receipt,manuscript:null}
  const {flow,data,saves}=harness({topics:[{...item,removed:false}],drafts:[]})
  const elem=()=>({focus(){},click(){this.onclick()},value:'',isConnected:true})
  const elements=new Map(),$=id=>{
    if(!elements.has(id))elements.set(id,elem())
    return elements.get(id)
  }
  const modal=$('production-modal'),body=$('modalBody'),review=elem(),compare=elem(),undo=elem()
  let reviewed,compared=0
  modal.showModal=()=>{modal.open=true}
  modal.close=()=>{modal.open=false}
  review.dataset={receiptReview:'row'}
  body.querySelectorAll=()=>[review]
  body.querySelector=s=>s==='[data-unlink-receipt]'?undo:compare
  const context={document:{getElementById:$,addEventListener(){}},$,escape:String,platforms:{},screen:'data',
    radarFollow:{async compare(){compared++}},toast(){},async openContentReview({workId}){reviewed=workId}}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/production/bridge.js'),'utf8'),context)
  context.loadArchive=async()=>{flow.sync([],[work]);return flow}
  await context.linkFromWork('row')
  assert.match($('receipt-options').innerHTML,/data-choose-topic="t1"/)
  $('receipt-options').onclick({target:{closest:()=>({dataset:{chooseTopic:'t1'}})}})
  assert.equal(data.publications.length,0)
  await $('receipt-confirm').onclick()
  assert.equal(data.publications.length,1)
  assert.equal(compared,1)
  assert.match(body.innerHTML,/24 小时 \/ 7 天/)
  assert.match(body.innerHTML,/data-receipt-review="row"/)
  undo.click();await $('receipt-confirm').onclick()
  assert.equal(data.publications.length,0)
  data.topics[0].removed=true
  const writes=saves()
  await context.linkFromWork('row')
  assert.match(body.innerHTML,/暂无可关联/)
  review.click()
  assert.equal(reviewed,'row')
  assert.equal(saves(),writes)
  assert.equal(data.topics.length,1)
})
