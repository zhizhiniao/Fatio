'use strict'

const positionFields={scene:'读者遇到的具体场景',result:'看完能做到什么',method:'我怎么帮他',proof:'我凭什么讲'}
const positionReview = (key,label) => '<button type="button" class="outline rs-sm" data-position-review="'+key+'" data-label="'+rEsc(label)+'">AI 评价</button>'
let positionResults=new Map()
try {positionResults=new Map(JSON.parse(localStorage.getItem('fatio.position.feedback')||'[]'))}catch{}
function profilePreview(p,compact=false) {
  return '<div class="pos-profile'+(compact?' compact':'')+'"><img class="pos-banner" src="'+rEsc(p.banner)+'" alt="账号主页横幅"><div class="pos-identity"><img class="pos-avatar" src="'+rEsc(p.avatar)+'" alt="账号头像"><h2>'+rEsc(p.name)+'</h2><p>'+rEsc(p.bio)+'</p></div></div>'
}
function profileSide(p) {
  return '<div class="pos-side-head"><h3>账号信息</h3><button class="outline rs-sm" data-pos="account">编辑资料</button></div>'+profilePreview(p,true)+'<div class="pos-actions"><button class="outline rs-sm" data-pos="preview">账号主页预览</button>'+positionReview('account','账号主页')+'</div>'
}
function positionOverview(f) {
  return '<section class="rd-block pos-section"><div class="rs-bh"><h3>一句话定位</h3><span class="rs-sp"></span>'+positionReview('position','一句话定位')+'<button class="outline rs-sm" data-pos="statement">编辑定位</button></div><p class="pos-statement">'+rEsc(f.position.sentence||'我帮助谁，用什么方法，让他完成什么事？')+'</p><dl class="pos-facts">'+[['服务对象',f.audience],...Object.entries(positionFields).map(([k,v])=>[v,f.position[k]])].map(([key,value])=>'<div><dt>'+key+'</dt><dd>'+rEsc(value||'待补充')+'</dd></div>').join('')+'</dl></section>'
}
function positionSeries(p) {
  return '<section class="rd-block pos-section"><div class="rs-bh"><h3>内容框架</h3><span class="rs-sp"></span>'+positionReview('content','内容框架')+'<button class="outline rs-sm" data-pos="series" data-index="-1">添加栏目</button></div>'+p.series.map((s,i)=>'<article class="pos-series"><div class="rs-bh"><h4>'+rEsc(s.name)+'</h4><span class="rs-sp"></span>'+positionReview('content',s.name)+'<button class="outline rs-sm" data-pos="series" data-index="'+i+'">编辑</button></div><p>'+rEsc(s.promise)+'</p><small>题目样例</small><ul>'+s.samples.map(t=>'<li>'+rEsc(t)+'</li>').join('')+'</ul></article>').join('')+'</section>'
}
function positionEvidence() {
  const f=radar.form,w=f.weights[radar.wTab],rows=(radar.positionCandidates||[]).filter(c=>c.purpose===radar.wTab)
  const total=c=>{let sum=0,weight=0;for(const [k,n] of Object.entries(w))if(n&&Number.isFinite(c.scores?.[k])){sum+=c.scores[k]*n;weight+=n}return weight?Math.round(sum/weight):null}
  const ordered=rows.map(c=>({c,score:total(c)})).sort((a,b)=>(b.score??-1)-(a.score??-1))
  return '<h3>候选选题与爆款证据</h3><p>按当前草稿权重试算，来源数据取自选题雷达。</p>'+ (ordered.map(({c,score},i)=>{
    const e=c.evidence||{}
    return '<article class="pos-series"><div class="rs-bh"><h4>'+rEsc(c.title)+'</h4><span class="rs-sp"></span><span>'+ (i<f.quota[radar.wTab]?'今日名额':'候补')+'</span><strong>'+rEsc(score??'—')+' 分</strong>'+positionReview('topic',c.title)+'</div><p>'+Object.entries(w).filter(([k])=>k in (c.scores||{})).map(([k,n])=>rEsc(RDIMS.find(d=>d[0]===k)?.[1]||f.customDims?.find(d=>d.key===k)?.name||k)+' '+rEsc(c.scores[k])+' × '+n+'%').join('　')+'</p><small>'+rEsc(e.by||'来源待补')+' · '+(e.profile&&e.video?'<a href="#" data-pos-work="'+rEsc(e.profile)+'" data-video="'+rEsc(e.video)+'">'+rEsc(e.work||'打开原作')+' ↗</a>':rEsc(e.work||'未记录作品'))+'</small><div>爆款倍数 '+(e.mult==null?(e.tier==='watch'?'观察中':'暂无可比基线'):rEsc(e.mult)+'×')+'　互动中位数 '+rEsc(e.base??'—')+'　记录日期 '+rEsc(c.day||'—')+'</div></article>'}).join('')||'<p class="rd-empty">雷达当前没有这类候选。换一个内容类型，或到选题雷达查看。</p>')
}
function posDialog(title,body) {
  const d=document.createElement('dialog');d.className='pos-dialog'
  d.setAttribute('aria-label',title)
  d.innerHTML='<header><h2>'+rEsc(title)+'</h2><button class="outline rs-sm" data-dismiss aria-label="关闭">关闭</button></header>'+body
  document.body.append(d);d.querySelector('[data-dismiss]').onclick=()=>d.close()
  d.onclose=()=>d.remove();d.showModal();return d
}
const posLabel=(name,key,value,limit=800)=>'<label>'+name+'<textarea name="'+key+'" maxlength="'+limit+'" rows="2">'+rEsc(value)+'</textarea></label>'
function posApply(){radar.dirty=true;renderRadarStandard()}
async function posReviewDialog(section,label,context,p,applySentence) {
  const d=posDialog(label+' · AI 评价','<form><label>你的想法<textarea rows="3" maxlength="2000" placeholder="可以先说个大概，也可以直接评价当前内容。"></textarea></label>'+(section==='account'?'<label>评价范围<select name="mode"><option value="visual">头像、横幅与账号文字（需识图模型）</option><option value="text">仅昵称和简介</option></select></label>':'')+'<div class="pos-actions"><button class="primary">开始评价</button></div></form><p role="status"></p><div class="pos-result"></div>')
  const form=d.querySelector('form'),idea=form.querySelector('textarea'),status=d.querySelector('[role=status]'),area=d.querySelector('.pos-result')
  const material=JSON.stringify([section,label,context,section==='account'?[p.name,p.bio,p.banner,p.avatar]:null])
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(material))
  const cacheKey=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
  function display(v) {
    area.innerHTML='<h3>'+Math.round(v.dimensions.reduce((n,m)=>n+m.score,0)/v.dimensions.length)+' / 100</h3><small>'+rEsc(v.model)+(v.visual?' · 已看主页合成图':section==='account'?' · 仅评价文字':' · 三项均分')+'</small><dl>'+v.dimensions.map(m=>'<div><dt>'+rEsc(m.name)+'　'+m.score+'</dt><dd>'+rEsc(m.reason)+'</dd></div>').join('')+'</dl><h4>修改建议</h4><p>'+rEsc(v.advice)+'</p>'+(v.sentence?'<blockquote>'+rEsc(v.sentence)+'</blockquote><button class="outline" data-adopt>带入定位编辑</button>':'')
    if(v.sentence)area.querySelector('[data-adopt]').onclick=()=>{d.close();if(applySentence)applySentence(v.sentence);else posStatement(v.sentence)}
  }
  const prior=positionResults.get(cacheKey);if(prior){idea.value=prior.idea;display(prior.result)}
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('button');button.disabled=true;idea.readOnly=true;area.replaceChildren();const visual=section==='account'&&form.elements.mode.value==='visual';status.textContent=visual?'正在看头像、横幅和简介…':'正在分析想法…'
    try{const result=await api['radar-position-review']({section,label,context:context.slice(0,6000),idea:idea.value.trim()||'请评价当前内容并给出具体改进建议。',textOnly:!visual,preview:visual?await profileComposite(p):undefined})
      if(positionResults.size>=25)positionResults.delete(positionResults.keys().next().value)
      positionResults.set(cacheKey,{result,idea:idea.value});status.textContent='';display(result)
      try{localStorage.setItem('fatio.position.feedback',JSON.stringify([...positionResults]))}catch{status.textContent='本次评价保留在当前窗口。'}
    }catch(err){status.textContent=err.message}finally{button.disabled=false;idea.readOnly=false}
  }
}
function posStatement(suggestion) {
  const f=radar.form,p=f.position
  const d=posDialog('编辑定位','<form>'+posLabel('一句话定位','sentence',suggestion??p.sentence)+'<button class="outline rs-sm" type="button" data-assist>AI 帮我梳理</button>'+posLabel('服务对象','audience',f.audience)+Object.entries(positionFields).map(([k,v])=>posLabel(v,k,p[k])).join('')+'<footer><button class="primary">应用到草稿</button></footer></form>')
  const form=d.querySelector('form')
  d.querySelector('[data-assist]').onclick=()=>posReviewDialog('position','一句话定位',JSON.stringify(Object.fromEntries(new FormData(form))),p,value=>{form.elements.sentence.value=value})
  form.onsubmit=e=>{e.preventDefault();for(const [k,v] of new FormData(form)){if(k==='audience')f.audience=v.trim();else p[k]=v.trim()}d.close();posApply()}
}
function posAccount(previewOnly) {
  const p={...radar.form.position}
  const d=posDialog(previewOnly?'账号主页预览':'编辑账号资料','<div class="pos-live"></div><form>'+(previewOnly?'':posLabel('昵称','name',p.name,80)+posLabel('简介','bio',p.bio)+'<div class="pos-files"><label>更换头像<input type="file" name="avatar" accept="image/png,image/jpeg,image/webp"></label><label>更换横幅<input type="file" name="banner" accept="image/png,image/jpeg,image/webp"></label></div>')+'<p role="status"></p><footer><button type="button" class="outline" data-visual>AI 评价主页</button>'+(previewOnly?'<button type="button" class="primary" data-edit>编辑资料</button>':'<button class="primary">应用到草稿</button>')+'</footer></form>')
  const live=d.querySelector('.pos-live'),form=d.querySelector('form'),status=form.querySelector('[role=status]'),render=()=>{live.innerHTML=profilePreview(p)}
  render();const versions={};let pending=0
  form.oninput=e=>{if(['name','bio'].includes(e.target.name)){p[e.target.name]=e.target.value;render()}}
  form.onchange=async e=>{const t=e.target;if(t.type!=='file'||!t.files[0])return;const key=t.name,version=versions[key]=(versions[key]||0)+1;pending++;status.textContent='正在生成预览…'
    try{const value=await positionUpload(t.files[0],key==='banner');if(versions[key]===version){p[key]=value;render();status.textContent=''}}catch(err){status.textContent=err.message}finally{pending--}}
  form.querySelector('[data-visual]').onclick=()=>{if(!pending)posReviewDialog('account','账号主页',p.name+'\n'+p.bio,p)}
  form.querySelector('[data-edit]')?.addEventListener('click',()=>{d.close();posAccount(false)})
  form.onsubmit=e=>{e.preventDefault();if(pending)return;if(!p.name.trim()){status.textContent='请填写昵称';return}Object.assign(radar.form.position,p);d.close();posApply()}
}
function posSeriesEdit(index) {
  const rows=radar.form.position.series,row=rows[index]||{name:'',promise:'',samples:[]}
  const d=posDialog('编辑内容栏目','<form>'+posLabel('栏目名称','name',row.name,80)+posLabel('每次交付什么','promise',row.promise,400)+posLabel('题目样例，每行一个','samples',row.samples.join('\n'),3800)+'<footer>'+(index>=0?'<button type="button" class="outline" data-remove>从草稿移除</button>':'')+'<button class="primary">应用到草稿</button></footer></form>')
  const form=d.querySelector('form');form.elements.name.required=true
  form.onsubmit=e=>{e.preventDefault();const next={name:form.elements.name.value.trim(),promise:form.elements.promise.value.trim(),samples:form.elements.samples.value.split(/\r?\n/).map(s=>s.trim().slice(0,240)).filter(Boolean).slice(0,16)};if(!next.name)return;if(index<0){if(rows.length>=20){toast('最多 20 个栏目');return}rows.push(next)}else rows[index]=next;d.close();posApply()}
  form.querySelector('[data-remove]')?.addEventListener('click',()=>{rows.splice(index,1);d.close();posApply()})
}
document.addEventListener('click',e=>{
  const source=e.target.closest('#radarstd [data-pos-work]');if(source){e.preventDefault();api['benchmark-open'](source.dataset.posWork,source.dataset.video).catch(err=>toast(err.message));return}
  const b=e.target.closest('#radarstd [data-pos],#radarstd [data-position-review]');if(!b||!radar.form)return
  const p=radar.form.position,k=b.dataset.pos
  if(k==='account'||k==='preview')return posAccount(k==='preview')
  if(k==='statement')return posStatement()
  if(k==='series')return posSeriesEdit(Number(b.dataset.index))
  const section=b.dataset.positionReview,label=b.dataset.label
  const scope=b.closest('.pos-series,.rd-block,.rs-slide'),context=[p.sentence,section==='account'?p.name+'\n'+p.bio:scope?.innerText||'',section==='rank'||section==='topic'?JSON.stringify({stage:radar.form.stage,weights:radar.form.weights,quota:radar.form.quota,preset:radar.form.preset,rules:radar.form.rules}):''].join('\n')
  posReviewDialog(section,label,context,p)
})
