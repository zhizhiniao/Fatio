'use strict'
const stageRoutes = { operations:'home', production:'benchmarks' }
let benchmarkLabels = {}
let benchmarkData = { profiles:[], videos:[] }, benchmarkSelected = '', benchmarkLoad = 0
const benchmarkReads = new Set(), benchmarkNotices = new Map()

const benchmarkName = p => p.name || (p.platform==='other' ? decodeBenchmarkPath(p.url) : p.platform==='douyin'&&p.uid.startsWith('MS4w')?'待读取的抖音博主':p.uid)
function decodeBenchmarkPath(url) {
  const u=new URL(url),name=u.pathname.split('/').filter(Boolean).at(-1)||u.hostname
  try{return decodeURIComponent(name)}catch{return name}
}
const benchmarkPlatform = p => p.platform==='other'?new URL(p.url).hostname:benchmarkLabels[p.platform]
const compactMetric = new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1})
function benchmarkMetric(n,label,icon) {
  const detail=label+' · '+(n==null?'平台未提供':n.toLocaleString('zh-CN'))
  return '<span class="benchmark-metric" aria-label="'+escape(detail)+'" title="'+escape(detail)+'"><i aria-hidden="true" data-icon="'+icon+'"></i>'+(n==null?'—':compactMetric.format(n))+'</span>'
}
const profileFilterIds=['benchmark-scope','benchmark-track','benchmark-fans','benchmark-relevance']
const trackTags=p=>[...new Set((p.tags||'').split(/[,，、]/).map(t=>t.trim()).filter(Boolean))]
function fanBand(n){
  if(n==null)return 'unknown'
  return String([1e4,1e5,1e6].filter(c=>n>=c).length)
}
function profileCard(row) {
  const name=benchmarkName(row),image=row.avatarImage?'<img src="'+escape(row.avatarImage)+'" alt="">':escape(Array.from(name)[0]||'·')
  const tally=(n,label)=>'<span title="'+(n==null?'平台未提供':n.toLocaleString('zh-CN'))+'">'+label+' <b>'+(n==null?'—':compactMetric.format(n))+'</b></span>'
  return '<button class="benchmark-person" data-benchmark="select" data-profile="'+escape(row.id)+'" aria-pressed="'+(row.id===benchmarkSelected)+'"><span class="benchmark-avatar">'+image+'</span><span class="benchmark-person-info"><span class="benchmark-identity"><strong>'+escape(name)+'</strong><span class="benchmark-platform">'+escape(benchmarkPlatform(row))+'</span></span><span class="benchmark-tallies">'+tally(row.followers,'粉丝')+tally(row.workCount,'平台作品')+'</span><span class="benchmark-classification">'+[...trackTags(row),...(row.relevance?[row.relevance+'相关']:[])].map(t=>'<small>'+escape(t)+'</small>').join('')+'</span></span></button>'
}
function benchmarkButton(label, command, profile, video = '') {
  return '<button class="outline" data-benchmark="' + command + '" data-profile="' + escape(profile) +
    '" data-video="' + escape(video) + '">' + escape(label) + '</button>'
}
function benchmarkRows(videos, shortlist) {
  const profiles = new Map(benchmarkData.profiles.map(p => [p.id,p]))
  return videos.map(v => {
    const p = profiles.get(v.profile)
    const author = shortlist ? '<small>' + escape(benchmarkName(p)) + ' · ' + benchmarkLabels[p.platform] + '</small>' : ''
    const extra=JSON.parse(v.metadata||'{}')
    const title=v.title.replace(/(^|[\s，。！？、])#[^\s#]+/gu,'$1').replace(/(?:#[^#\s]+)+$/u,'').trim()||'无标题作品'
    const metrics=benchmarkMetric(v.likes,'点赞','thumbs-up')+benchmarkMetric(extra.comments,'评论','message-circle')+
      benchmarkMetric(extra.shares,'转发','forward')+benchmarkMetric(extra.collects,'收藏','bookmark')
    const date=v.published?'<time>'+escape(new Date(v.published).toLocaleDateString('zh-CN'))+'</time>':''
    const action=(command,label,icon)=>'<button class="benchmark-icon-action" data-benchmark="'+command+'" data-profile="'+escape(p.id)+'" data-video="'+escape(v.id)+'" aria-label="'+label+'" title="'+label+'"><i data-icon="'+icon+'" aria-hidden="true"></i></button>'
    return '<article class="benchmark-video"><div class="prod-poster">'+radarBadge(v)+(v.coverImage?'<img src="'+escape(v.coverImage)+'" loading="lazy" alt="">':'<i data-icon="image" aria-label="暂无封面"></i>')+date+'</div><div class="prod-work-copy">'+author+'<h3 title="'+escape(title)+'">'+escape(title)+'</h3><div class="benchmark-metrics">'+metrics+'</div>'+radarType(v)+'</div><div class="benchmark-actions">'+(['hot','potential'].includes(radarScore(v)?.tier)?'<button class="outline radar-dig" data-benchmark="dig" data-profile="'+escape(p.id)+'" data-video="'+escape(v.id)+'">挖评论</button>':'')+benchmarkButton('一键提取','extract',p.id,v.id)+benchmarkButton('查看作品','details',p.id,v.id)+action('import','导入此作品文件','file-input')+'</div></article>'
  }).join('')
}
let benchmarkView='list', radarInfo=null, radarSeenBefore=0
const radarScore=v=>radarInfo?.scores?.[v.profile+':'+v.id]
function radarUpdated(h){return h==null?'—':h<24?h+' 小时前':h<48?'昨天':h<720?Math.round(h/24)+' 天前':'停更 '+Math.round(h/24)+' 天'}
function radarTracks(p){return p.track1?'<small class="radar-track">'+escape(p.track1)+'</small>'+(p.track2?'<small>'+escape(p.track2)+'</small>':'')+(p.trackPending?'<small class="radar-pending">待确认</small>':''):'<small class="radar-none">未分类</small>'}
function radarRow(p,o){
  const name=benchmarkName(p),image=p.avatarImage?'<img src="'+escape(p.avatarImage)+'" alt="">':escape(Array.from(name)[0]||'·'),h=o?.hoursSince
  return '<button class="radar-row'+(h!=null&&h>=720?' is-stale':'')+'" data-benchmark="select" data-profile="'+escape(p.id)+'"><span class="benchmark-avatar">'+image+'</span><span class="radar-name"><strong>'+escape(name)+'</strong><small>'+escape(benchmarkPlatform(p))+'</small></span>'+
    (o?.newCount?'<span class="radar-unread" title="'+o.newCount+' 条新作品">'+o.newCount+'</span>':'<span></span>')+'<span class="radar-tracks">'+radarTracks(p)+'</span><span class="radar-latest'+(o?.newCount?' is-new':'')+'">'+escape(o?.latestTitle||'还没有收录作品')+'</span><span class="radar-upd'+(h!=null&&h<24?' is-today':'')+'">'+radarUpdated(h)+'</span><span class="radar-num">'+(o?.hot30||'—')+'</span><span class="radar-num">'+(p.followers==null?'—':compactMetric.format(p.followers))+'</span></button>'
}
const creatorList={view:'recent',page:1}
function radarList(profiles){
  const ov=new Map((radarInfo?.overview||[]).map(o=>[o.id,o]))
  const query=$('creator-search').value.trim().toLocaleLowerCase(), span=Number($('creator-period').value)
  const matches=profiles.filter(p=>!query||[benchmarkName(p),p.uid,p.track1,p.track2,ov.get(p.id)?.latestTitle].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))
  const recent=p=>(ov.get(p.id)?.hoursSince??Infinity)<span
  const groups={recent:matches.filter(recent),focus:matches.filter(p=>p.priorityFollow),all:matches}
  const names={recent:'最近更新',focus:'重点关注',all:'全部博主'}
  for(const button of document.querySelectorAll('[data-creator-view]')){
    const key=button.dataset.creatorView
    button.textContent=names[key]+' · '+groups[key].length;button.setAttribute('aria-pressed',String(key===creatorList.view))
  }
  $('creator-period').hidden=creatorList.view!=='recent'
  const rows=groups[creatorList.view].sort((a,b)=>(ov.get(b.id)?.lastPublished||0)-(ov.get(a.id)?.lastPublished||0)||String(a.id).localeCompare(String(b.id)))
  const today=benchmarkData.profiles.filter(p=>(ov.get(p.id)?.hoursSince??1e9)<24).length,fresh=benchmarkData.profiles.reduce((n,p)=>n+(ov.get(p.id)?.newCount||0),0)
  const all=benchmarkData.profiles.length,untagged=benchmarkData.profiles.filter(p=>!p.track1).length
  $('radar-summary').innerHTML='今天 <b>'+today+'</b> 位更新 · <b>'+fresh+'</b> 条新作品 · '+(rows.length<all?'显示 '+rows.length+' / '+all:'共 '+all)+' 位'
  const tagBtn=$('radar-batch-tag');if(!tagBtn.disabled)tagBtn.textContent=untagged?'AI 批量打标 · '+untagged+' 位未分类':'AI 批量打标'
  let html='<div class="radar-head"><span></span><span>博主</span><span></span><span>赛道</span><span>最新作品</span><span>最近更新</span><span>30 天爆款</span><span>粉丝</span></div>',g=''
  const size=Number($('creator-size').value),pages=Math.max(1,Math.ceil(rows.length/size))
  creatorList.page=Math.max(1,Math.min(creatorList.page,pages))
  const start=(creatorList.page-1)*size, slice=rows.slice(start,start+size)
  $('creator-pages').textContent=pages;$('creator-page').max=pages;$('creator-page').value=creatorList.page
  $('creator-prev').disabled=creatorList.page===1;$('creator-next').disabled=creatorList.page===pages
  $('creator-count').textContent=rows.length?(start+1)+'–'+(start+slice.length)+' / '+rows.length+' 位':'0 位'
  if(!slice.length)html+='<p class="benchmark-empty">'+(!all?'还没有添加博主。':query?'没有匹配这个关键词的博主。':creatorList.view==='recent'?'这个时间范围内暂无更新。':creatorList.view==='focus'?'还没有符合条件的重点关注博主。':'没有符合筛选条件的博主。')+'</p>'
  for (const p of slice) {
    const o = ov.get(p.id)
    const group = o?.group || '还没有作品'
    if (group !== g) html += '<div class="radar-group">' + escape(group) + '</div>'
    g = group
    html += radarRow(p, o)
  }
  return html
}
function radarBadge(v){
  const s=radarScore(v),fresh=radarSeenBefore&&v.published>radarSeenBefore?'<span class="radar-new">新</span>':''
  if(!s)return fresh
  return fresh+(s.tier==='watch'?'<span class="radar-badge is-watch">观察中</span>':s.tier==='hot'?'<span class="radar-badge">爆款 '+s.mult+'×</span>':s.tier==='potential'?'<span class="radar-badge is-potential">潜力 '+s.mult+'×</span>':'')
}
function radarType(v){
  const s=radarScore(v);if(!s)return ''
  const t=s.tier==='watch'?'发布不足 48 小时，之后再算倍数':s.insufficient?'作品太少，暂不计算倍数':s.mult!=null?'倍数 '+s.mult+'×':''
  return '<small class="radar-type">'+(s.type?'<b>'+s.type+'</b> · ':'')+t+'</small>'
}
const radarTrackDialog=()=>document.getElementById('radar-track-dialog')||document.body.appendChild(Object.assign(document.createElement('dialog'),{id:'radar-track-dialog',className:'radar-dialog'}))
function editTrack(rows){
  const d=radarTrackDialog(),tracks=radarInfo?.tracks||[],ok=rows.filter(r=>!r.error)
  d.innerHTML='<h2>编辑赛道</h2><p>一级赛道从赛道体系里选，二级细分自己写。手动改过的会作为以后 AI 打标的参照。</p>'+'<table><thead><tr><th>博主</th><th>一级赛道</th><th>二级细分</th><th>相关性</th></tr></thead><tbody>'+rows.map(r=>{const p=benchmarkData.profiles.find(x=>x.id===r.id);const name=escape(p?benchmarkName(p):r.id)
    if(r.error)return '<tr class="is-error"><td><b>'+name+'</b><small>'+escape(r.error)+'</small></td><td colspan="3">未打标</td></tr>'
    return '<tr data-track-row="'+escape(r.id)+'" data-conf="'+r.conf+'" class="'+(r.conf<0.7?'is-low':'')+'"><td><b>'+name+'</b><small>'+escape(r.basis)+'</small>'+'</td><td><select data-f="track1">'+tracks.map(t=>'<option'+(t===r.track1?' selected':'')+'>'+escape(t)+'</option>').join('')+'</select></td><td><input data-f="track2" maxlength="20" value="'+escape(r.track2)+'"></td><td><select data-f="relevance">'+['高','中','低'].map(x=>'<option'+(x===r.relevance?' selected':'')+'>'+x+'</option>').join('')+'</select></td></tr>'}).join('')+'</tbody></table><div class="radar-dialog-actions"><button class="outline" data-radar-close>取消</button><button class="primary" data-radar-apply'+(ok.length?'':' disabled')+'>'+'保存'+'</button></div>'
  d.onclick=async e=>{
    if(e.target.closest('[data-radar-close]'))d.close()
    if(!e.target.closest('[data-radar-apply]'))return
    e.target.disabled=true
    try{for(const tr of d.querySelectorAll('[data-track-row]')){const conf=Number(tr.dataset.conf);await api['radar-track'](tr.dataset.trackRow,{track1:tr.querySelector('[data-f=track1]').value,track2:tr.querySelector('[data-f=track2]').value,relevance:tr.querySelector('[data-f=relevance]').value,trackConf:conf,trackSource:'manual',trackPending:conf<0.7,trackBasis:rows.find(r=>r.id===tr.dataset.trackRow)?.basis||''})}
      d.close();toast('赛道已保存');await loadBenchmarks()}
    catch(err){toast(err.message);e.target.disabled=false}
  }
  d.showModal()
}
function showBatchTrackReview(rows){
  const dialog=document.createElement('dialog')
  dialog.className='track-review'
  dialog.setAttribute('aria-labelledby','batch-track-title')
  const tracks=radarInfo?.tracks||[]
  const drafts=rows.map(row=>{
    const profile=benchmarkData.profiles.find(p=>p.id===row.id)
    return {...row,name:profile?benchmarkName(profile):row.id,track1:tracks.includes(row.track1)?row.track1:tracks[0]||'',track2:row.track2||'',relevance:row.relevance||'中'}
  })
  const initial=drafts.map(r=>[r.track1,r.track2,r.relevance])
  const valid=drafts.filter(row=>!row.error)
  let index=Math.max(0,drafts.findIndex(row=>!row.error)),saving=false
  dialog.innerHTML='<header><h2 id="batch-track-title">AI 批量打标</h2><p>核对博主的赛道和相关性，确认后一并采纳。</p></header>'+
    '<div class="track-panes"><section class="track-list"><h3>博主列表 <small>'+drafts.length+' 位</small><small data-modified></small></h3><div class="track-scroll"><table><thead><tr><th>博主</th><th>一级赛道</th><th>二级细分</th><th>相关性</th><th>AI 把握</th></tr></thead><tbody></tbody></table></div></section><aside class="track-editor"></aside></div>'+
    '<footer><small>AI 把握低于 70% 的博主，采纳后标为「待确认」。</small><button class="outline" data-cancel>取消</button><button class="primary" data-apply>采纳 '+valid.length+' 位博主</button></footer>'
  const tbody=dialog.querySelector('tbody'),editor=dialog.querySelector('aside'),apply=dialog.querySelector('[data-apply]')
  function renderList(){
    const count=drafts.filter((r,i)=>r.track1!==initial[i][0]||r.track2!==initial[i][1]||r.relevance!==initial[i][2]).length
    dialog.querySelector('[data-modified]').textContent=count?'已修改 '+count+' 位':'未修改'
    tbody.innerHTML=drafts.map((r,i)=>'<tr data-index="'+i+'" class="'+(i===index?'chosen':'')+'"><th><button type="button" aria-pressed="'+(i===index)+'">'+escape(r.name)+'</button></th>'+
      (r.error?'<td colspan="4">未打标</td>':'<td>'+escape(r.track1)+'</td><td>'+escape(r.track2)+'</td><td>'+escape(r.relevance)+'</td><td>'+Math.round(r.conf*100)+'%'+(r.conf<.7?' · 待确认':'')+'</td>')+'</tr>').join('')
  }
  function renderEditor(){
    const r=drafts[index]
    if(!r){editor.textContent='暂无打标建议';return}
    editor.innerHTML='<div class="track-step"><strong>标签详情</strong><button data-prev aria-label="上一位" '+(index===0?'disabled':'')+'>‹</button><button data-next aria-label="下一位" '+(index===drafts.length-1?'disabled':'')+'>›</button></div><h3>'+escape(r.name)+'</h3>'+
      (r.error?'<p>'+escape(r.error)+'</p>':'<label>一级赛道<select data-field="track1">'+tracks.map(t=>'<option '+(t===r.track1?'selected':'')+'>'+escape(t)+'</option>').join('')+'</select></label>'+
      '<label>二级细分<input data-field="track2" maxlength="20"></label><fieldset><legend>相关性</legend>'+['高','中','低'].map(v=>'<button data-level="'+v+'" aria-pressed="'+(r.relevance===v)+'">'+v+'</button>').join('')+'</fieldset><h4>AI 判断依据</h4><p>'+escape(r.basis||'暂无依据')+'</p>')
    const input=editor.querySelector('input')
    if(input)input.value=r.track2
  }
  function select(i){index=i;renderList();renderEditor();tbody.rows[i]?.scrollIntoView({block:'nearest'})}
  dialog.oninput=e=>{
    const field=e.target.dataset.field
    if(field&&!saving){drafts[index][field]=e.target.value;renderList()}
  }
  dialog.onclick=async e=>{
    if(saving)return
    const row=e.target.closest('[data-index]'),b=e.target.closest('button')
    if(row){select(Number(row.dataset.index));tbody.rows[index].querySelector('button').focus({preventScroll:true});return}
    if(!b)return
    if(b.hasAttribute('data-prev'))return select(index-1)
    if(b.hasAttribute('data-next'))return select(index+1)
    if(b.dataset.level){drafts[index].relevance=b.dataset.level;renderList();renderEditor();return}
    if(b.hasAttribute('data-cancel'))return dialog.close()
    if(b!==apply)return
    saving=true;dialog.inert=true
    try{
      await api['radar-track-batch'](valid.map(r=>({id:r.id,patch:{track1:r.track1,track2:r.track2,relevance:r.relevance,trackConf:r.conf,trackSource:'ai',trackPending:r.conf<.7,trackBasis:r.basis||''}})))
      dialog.close();toast('已为 '+valid.length+' 位博主打标');await loadBenchmarks()
    }catch(err){toast(err.message)}finally{saving=false;dialog.inert=false}
  }
  dialog.oncancel=e=>{if(saving)e.preventDefault()}
  dialog.onclose=()=>dialog.remove()
  apply.disabled=!valid.length||!tracks.length
  document.body.append(dialog);renderList();renderEditor();dialog.showModal()
}
function radarDigDialog(){return document.getElementById('radar-dig-dialog')||document.body.appendChild(Object.assign(document.createElement('dialog'),{id:'radar-dig-dialog',className:'radar-dialog'}))}
function radarPainsHTML(r){
  if(!r.groups.length)return '<p>AI 没有在 '+r.total+' 条评论里找到痛点原话（'+r.ignored+' 条是夸赞、求链接或闲聊）。可以换一条作品试试。</p>'
  return '<p>共 '+r.total+' 条评论，AI 挑出 '+r.groups.reduce((a,g)=>a+g.items.length,0)+' 条痛点原话，忽略 '+r.ignored+' 条。原文未改动，可以取消勾选。</p>'+r.groups.map(g=>'<h3 class="radar-pain-group">'+escape(g.map)+' <small>'+g.items.length+' 条</small></h3>'+g.items.map(q=>'<label class="radar-pain"><input type="checkbox" value="'+escape(q.id)+'" checked><span>'+escape(q.text)+(q.question?' <em>提问</em>':'')+'</span><small>♡ '+(q.likes??'—')+'</small></label>').join('')).join('')
}
async function openRadarDig(profile,video){
  const d=radarDigDialog(),v=benchmarkData.videos.find(x=>x.profile===profile&&x.id===video)
  const head='<h2>挖评论 · '+escape(v?.title||'')+'</h2>'
  const done=r=>{d.innerHTML=head+radarPainsHTML(r)+'<div class="radar-dialog-actions"><button class="outline" data-dig="redo">重新读取评论</button><button class="outline" data-dig="close">关闭</button>'+(r.groups.length?'<button class="primary" data-dig="make">生成候选卡</button>':'')+'</div>'}
  const paste=msg=>{d.innerHTML=head+'<p>'+escape(msg)+'</p><textarea id="radar-paste" rows="10" placeholder="每行一条评论，行尾可以写点赞数，例如：&#10;试了三个接码平台都收不到验证码 412"></textarea><div class="radar-dialog-actions"><button class="outline" data-dig="close">关闭</button><button class="primary" data-dig="paste">用这些评论</button></div>'}
  const run=async fn=>{d.innerHTML=head+'<p>正在读取热评（最多 100 条），再由 AI 挑出痛点原话。读取需要十几秒，请不要关闭发条。</p>';try{const r=await fn();if(r.needPaste)paste(r.error);else done(r)}catch(e){paste(e.message)}}
  d.onclick=async e=>{
    const b=e.target.closest('[data-dig]');if(!b)return
    if(b.dataset.dig==='close')d.close()
    if(b.dataset.dig==='redo')await run(()=>api['radar-dig'](profile,video))
    if(b.dataset.dig==='paste'){const text=document.getElementById('radar-paste').value;if(!text.trim())return;await run(()=>api['radar-dig-paste'](profile,video,text))}
    if(b.dataset.dig==='make'){
      const ids=[...d.querySelectorAll('.radar-pain input:checked')].map(i=>i.value)
      if(!ids.length){toast('请至少选一条痛点原话');return}
      b.disabled=true;b.textContent='AI 正在写候选卡…'
      try{const r=await api['radar-generate'](profile,video,ids);d.close();toast('生成 '+r.created.length+' 张候选卡'+(r.out.length?'，'+r.out.length+' 张命中不做清单被拦下':''));if(r.created.length)await navigate('radar')}
      catch(err){toast(err.message);b.disabled=false;b.textContent='生成候选卡'}
    }
  }
  d.showModal()
  const have=await api['radar-pains'](profile,video)
  if(have.total)done(have);else await run(()=>api['radar-dig'](profile,video))
}
function renderBenchmarks() {
  const videos=benchmarkData.videos
  const [platform,track,fans,relevance]=profileFilterIds.map(id=>$(id).value)
  $('benchmark-reset').hidden=!(platform||track||fans||relevance||$('creator-search').value)
  const layout=document.querySelector('#benchmarks .benchmark-layout')
  layout.classList.toggle('is-list',benchmarkView==='list');layout.classList.toggle('is-detail',benchmarkView==='detail')
  const profiles=benchmarkData.profiles.filter(p=>(!platform||p.platform===platform)&&(!track||(track==='__none'?!p.track1:p.track1===track||trackTags(p).includes(track)))&&(!fans||fanBand(p.followers)===fans)&&(!relevance||(p.relevance||'unknown')===relevance))
  const p = profiles.find(row => row.id === benchmarkSelected) || profiles[0]
  benchmarkSelected = p?.id || ''
  $('benchmark-profiles').innerHTML = radarList(profiles)
  if(benchmarkView==='list'){$('benchmark-status').textContent=benchmarkNotices.get(benchmarkSelected)||'';return}
  const works = videos.filter(v => v.profile === benchmarkSelected && (v.title+v.description).includes($('benchmark-filter').value)), reading = benchmarkReads.has(benchmarkSelected)
  if($('benchmark-sort').value==='mult')works.sort((a,b)=>(radarScore(b)?.mult??-1)-(radarScore(a)?.mult??-1))
  if($('benchmark-sort').value==='engagement'){const score=v=>{const m=JSON.parse(v.metadata);return (v.likes||0)+(m.comments||0)+(m.collects||0)+(m.shares||0)};works.sort((a,b)=>score(b)-score(a))}
  $('benchmark-status').textContent = reading ? '正在读取博主主页…' : p?.error || benchmarkNotices.get(benchmarkSelected) || ''
  $('benchmark-heading').innerHTML = p ? '<div><h2>' + escape(benchmarkName(p)) + '</h2><small>' +
    escape(benchmarkPlatform(p)) + ' · 平台作品 '+(p.workCount==null?'—':p.workCount.toLocaleString('zh-CN'))+' · 本机已收录 ' + videos.filter(v=>v.profile===p.id).length + ' 条视频' + ($('benchmark-filter').value?' · 匹配 '+works.length+' 条':'') + (p.checked ? ' · 上次读取 ' + fmtDate(p.checked) : '') +
    '</small></div><div class="benchmark-actions">' + (p.url?benchmarkButton('打开主页','open',p.id):'') +
    '<button class="outline" data-benchmark="priority" data-profile="'+escape(p.id)+'" aria-pressed="'+Boolean(p.priorityFollow)+'">'+(p.priorityFollow?'★ 已重点关注':'☆ 重点关注')+'</button>' +
    (benchmarkData.readable.includes(p.platform)?benchmarkButton('立即更新','read',p.id) + '<label class="benchmark-track-toggle"><input type="checkbox" data-prod-track="'+escape(p.id)+'" '+(p.tracked?'checked':'')+'>自动更新</label>':'') + (p.platform==='douyin'?benchmarkButton('补读历史作品','history',p.id):'') + '<button class="outline" id="benchmark-edit-tags" data-benchmark="tags" data-profile="'+escape(p.id)+'">编辑标签</button>' + benchmarkButton('编辑赛道','trackedit',p.id) + benchmarkButton('移除博主','remove',p.id) + '</div>' : '<h2>博主视频</h2>'
  if(benchmarkView==='detail')$('benchmark-heading').insertAdjacentHTML('afterbegin','<button class="outline radar-back" data-benchmark="back">← 返回博主列表</button>')
  const read = $('benchmark-heading').querySelector('[data-benchmark=read]')
  if (read) read.disabled = reading
  const historyButton=$('benchmark-heading').querySelector('[data-benchmark=history]')
  if(historyButton)historyButton.disabled=reading
  $('benchmark-works').innerHTML = benchmarkRows(works,false) || '<p class="benchmark-empty">' +
    (!p ? '添加主页后，这里会显示可以查看和收藏的视频。' : reading ? '正在查找公开视频…' :
      $('benchmark-filter').value?'没有匹配的作品。':p.checked ? '本次可见的作品中还没有视频。' : (benchmarkData.readable.includes(p.platform)?'暂未收录视频。':p.url?'可打开主页查看作品。':'此账号暂未提供公开作品链接。')) + '</p>'

}
async function loadBenchmarks() {
  const version = ++benchmarkLoad
  const result = await api['benchmark-list']()
  if (version !== benchmarkLoad) return
  benchmarkLabels = result.labels
  const options=Object.entries(benchmarkLabels).map(([id,name])=>'<option value="'+escape(id)+'">'+escape(name)+'</option>').join('')
  if (!$('benchmark-platform').options.length) {
    $('benchmark-platform').innerHTML=options
    $('benchmark-platform').value='douyin'
    $('benchmark-scope').innerHTML='<option value="">全部平台</option>'+options
  }
  const track=$('benchmark-track'), previous=track.value
  try{radarInfo=await api['radar-creators']()}catch{radarInfo=null}
  if (version !== benchmarkLoad) return
  const tags=[...new Set([...result.profiles.map(p=>p.track1).filter(Boolean),...result.profiles.flatMap(trackTags)])].sort((a,b)=>a.localeCompare(b,'zh-CN'))
  track.innerHTML='<option value="">全部赛道</option>'+tags.map(t=>'<option value="'+escape(t)+'">'+escape(t)+'</option>').join('')+'<option value="__none">未分类</option>'
  track.value=tags.includes(previous)||previous==='__none'?previous:''
  benchmarkData = result
  renderBenchmarks()
}
async function readBenchmark(id,history=false) {
  if (benchmarkReads.has(id)) return
  benchmarkReads.add(id)
  renderBenchmarks()
  try {
    if(history){
      $('benchmark-status').textContent='正在翻阅该博主的历史作品…'
      const report=await api['benchmark-history'](id)
      benchmarkNotices.set(id,'新增 '+report.added+' 条视频。'+(report.ended?'已到达可见列表末页。':'平台暂未继续返回历史作品。'))
    }else{
      const count = await api['benchmark-read'](id)
      benchmarkNotices.set(id,'本次读到 ' + count + ' 条公开视频。')
    }
  } catch (e) { benchmarkNotices.set(id,e.message) }
  finally {
    benchmarkReads.delete(id)
    await loadBenchmarks()
  }
}
document.getElementById('benchmark-form').addEventListener('submit', async event => {
  event.preventDefault()
  const field = $('benchmark-url'), submit = event.currentTarget.querySelector('button')
  if (submit.disabled) return
  submit.disabled = true
  const picker=$('benchmark-pick-douyin');picker.hidden=true
  try {
    const platform=$('benchmark-platform').value,value=field.value.trim().replace(/\\:/g,':')
    let url=value
    if(['douyin','xhs'].includes(platform)&&!value.includes('://')){
      if(platform==='xhs'&&/^[a-f0-9]{24}$/i.test(value))url='https://www.xiaohongshu.com/user/profile/'+value
      else if(platform==='douyin'&&/^MS4w[\w-]+$/.test(value))url='https://www.douyin.com/user/'+value
      else{
        radarAddStatus('正在平台查找账号…')
        let matches
        try{matches=await api['benchmark-lookup'](platform,value)}
        catch(err){
          if(platform==='douyin'){picker.hidden=false;picker.dataset.query=value}
          throw err
        }
        if(!matches.length)throw Error('平台未返回可核对的账号，请粘贴完整博主主页链接。')
        if(matches.length===1&&matches[0].exact){
          url=matches[0].url
        }else{
          showModal('选择要跟踪的账号',matches.map((m,i)=>'<button data-prod-match="'+i+'">'+esc(m.name)+' · '+esc(m.handle||m.uid)+'</button>').join(''))
          $('modalBody').querySelectorAll('[data-prod-match]').forEach(b=>b.onclick=()=>{
            field.value=matches[Number(b.dataset.prodMatch)].url;$('production-modal').close();$('benchmark-form').requestSubmit()
          })
          return
        }
      }
    }
    const id = await api['benchmark-add'](url,platform)
    radarAddStatus('');document.getElementById('benchmark-add-dialog').close()
    field.value = ''
    profileFilterIds.forEach(key=>$(key).value='')
    creatorList.view='all';creatorList.page=1;$('creator-search').value=''
    benchmarkSelected = id
    await loadBenchmarks()
    if(benchmarkData.readable.includes(benchmarkData.profiles.find(p=>p.id===id)?.platform))await readBenchmark(id)
    else {const saved=benchmarkData.profiles.find(p=>p.id===id);benchmarkNotices.set(id,saved?.url?'主页已保存，此平台可通过「打开主页」查看作品。':'平台账号已保存。');renderBenchmarks()}
  } catch (e) { radarAddStatus(e.message) }
  finally { submit.disabled = false }
})
document.addEventListener('click', async event => {
  const b = event.target.closest('[data-benchmark]')
  if (!b) return
  const { benchmark, profile, video } = b.dataset
  try {
    if (benchmark === 'select') {
      benchmarkSelected = profile
      benchmarkView = 'detail'
      const row=benchmarkData.profiles.find(x=>x.id===profile),o=radarInfo?.overview?.find(x=>x.id===profile)
      radarSeenBefore=row?.seenAt||0
      if(row)row.seenAt=Date.now()
      if(o)o.newCount=0
      renderBenchmarks()
      api['radar-creator-seen'](profile).catch(()=>{})
    } else if (benchmark === 'priority') {
      b.disabled = true
      try {
        await api['production-profile'](profile, { priorityFollow: b.getAttribute('aria-pressed') !== 'true' })
        await loadBenchmarks()
      } finally { b.disabled = false }
    } else if (benchmark === 'back') {
      benchmarkView = 'list'
      radarSeenBefore = 0
      renderBenchmarks()
    } else if (benchmark === 'dig') {
      await openRadarDig(profile,video)
    } else if (benchmark === 'trackedit') {
      const p=benchmarkData.profiles.find(x=>x.id===profile)
      if(p)editTrack([{id:p.id,track1:p.track1||radarInfo?.tracks?.[0]||'',track2:p.track2||'',conf:1,relevance:p.relevance||'中',basis:p.trackBasis||''}])
    } else if (benchmark === 'batchtag') {
      const ids=benchmarkData.profiles.filter(p=>!p.track1).map(p=>p.id)
      if(!ids.length){toast('所有博主都已分类');return}
      b.disabled=true;b.textContent='AI 打标中…'
      $('benchmark-status').textContent='AI 正在给 '+ids.length+' 位未分类博主打标，每 8 位一批，共 '+Math.ceil(ids.length/8)+' 批…'
      try{showBatchTrackReview(await api['radar-track-suggest'](ids));$('benchmark-status').textContent=''}
      finally{b.disabled=false;renderBenchmarks()}
    } else if (benchmark === 'read' || benchmark==='history') await readBenchmark(profile,benchmark==='history')
    else if(benchmark==='details')showBenchmarkWork(profile,video)
    else if(benchmark==='extract'||benchmark==='import'){
      b.disabled=true
      try{
        $('benchmark-status').textContent='正在保存视频和发布文案…'
        const asset=await api['production-extract'](profile,video,benchmark==='import')
        if(asset){benchmarkNotices.set(profile,'视频已保存至选题池');const flow=await initProduction();flow.restoreAsset(asset);await navigate('shortlist');toast('视频与原文已收入选题池')}
      }catch(e){
        $('benchmark-status').textContent=e.message+'。可以重试，或导入此作品文件。'
      }
      finally{b.disabled=false}
    }else if(benchmark==='tags')editProductionTags(benchmarkData.profiles.find(p=>p.id===profile))
    else if (benchmark === 'open') await api['benchmark-open'](profile,video)
    else if (benchmark === 'remove') {
      if (!window.confirm('停止跟踪这位博主并移除收录列表？已提取的素材和文稿会保留。')) return
      await api['benchmark-remove'](profile)
      benchmarkNotices.delete(profile)
      await loadBenchmarks()
    } else {
      await api['benchmark-save'](profile,video,benchmark === 'save')
      await loadBenchmarks()
    }
  } catch (e) { toast(e.message) }
})

document.getElementById('benchmark-pick-douyin').onclick=async event=>{
  const picker=event.currentTarget,query=picker.dataset.query
  picker.disabled=true
  try{
    const url=await api['benchmark-pick-douyin'](query)
    if(url&&$('benchmark-platform').value==='douyin'&&$('benchmark-url').value.trim()===query){
      $('benchmark-url').value=url;$('benchmark-form').requestSubmit()
    }
  }catch(err){$('benchmark-status').textContent=err.message}
  finally{picker.disabled=false}
}
document.getElementById('benchmark-url').oninput=()=>{$('benchmark-pick-douyin').hidden=true}
document.getElementById('benchmark-platform').onchange=()=>{
  $('benchmark-pick-douyin').hidden=true
  const platform=$('benchmark-platform').value
  $('benchmark-form').querySelector('button').textContent=benchmarkData.readable.includes(platform)?'添加并读取':'添加博主'
  $('benchmark-url').placeholder=platform==='other'?'粘贴博主的完整 HTTPS 主页地址':platform==='douyin'?'输入抖音号、主页链接或整段分享口令':'输入平台用户 ID 或粘贴完整主页网址'
}
document.getElementById('benchmark-filter').oninput=renderBenchmarks
document.getElementById('benchmark-sort').onchange=renderBenchmarks

function creatorPage(page=1){creatorList.page=Math.max(1,Math.floor(Number(page)||1));renderBenchmarks();$('benchmark-profiles').scrollTop=0}
for(const id of [...profileFilterIds,'creator-period','creator-size'])document.getElementById(id).onchange=()=>creatorPage()
document.getElementById('creator-search').oninput=()=>creatorPage()
document.getElementById('creator-page').onchange=e=>creatorPage(e.target.value)
document.getElementById('creator-page').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();creatorPage(e.target.value)}}
document.getElementById('creator-prev').onclick=()=>creatorPage(creatorList.page-1)
document.getElementById('creator-next').onclick=()=>creatorPage(creatorList.page+1)
document.querySelectorAll('[data-creator-view]').forEach(b=>b.onclick=()=>{creatorList.view=b.dataset.creatorView;creatorPage()})
document.getElementById('benchmark-reset').onclick=()=>{profileFilterIds.forEach(id=>document.getElementById(id).value='');document.getElementById('creator-search').value='';creatorPage()}

function showBenchmarkWork(profileId,videoId){
  const author=benchmarkData.profiles.find(p=>p.id===profileId)
  const work=benchmarkData.videos.find(v=>v.profile===profileId&&v.id===videoId)
  if(!author||!work)return
  const extra=JSON.parse(work.metadata||'{}')
  const metrics=[['点赞',work.likes,'thumbs-up'],['评论',extra.comments,'message-circle'],['转发',extra.shares,'forward'],['收藏',extra.collects,'bookmark']]
  const stats=metrics.map(([label,value,icon])=>'<div><dt><i aria-hidden="true" data-icon="'+icon+'"></i>'+label+'</dt><dd>'+(value==null?'—':escape(value.toLocaleString('zh-CN')))+'</dd></div>').join('')
  const posted=work.published?' · '+new Date(work.published).toLocaleDateString('zh-CN'):''
  const poster=work.coverImage?' poster="'+escape(work.coverImage)+'"':''
  showModal('作品详情','<article class="benchmark-detail"><h3>'+escape(work.title)+'</h3><small>'+escape(benchmarkName(author)+' · '+benchmarkPlatform(author)+posted)+'</small><video id="benchmark-player" controls playsinline preload="metadata"'+poster+'></video><div class="benchmark-watch"><button class="primary" id="benchmark-watch">在线看（含评论）</button><button class="outline" id="benchmark-play">下载到本地播放</button>'+(['douyin','xhs'].includes(author.platform)?'<button class="outline" id="benchmark-dig">挖评论</button>':'')+' <span role="status" id="benchmark-play-status"></span></div><dl>'+stats+'</dl>'+(work.description&&work.description!==work.title?'<details><summary>发布文案</summary><p>'+escape(work.description)+'</p></details>':'')+'</article>')
  const player=$('benchmark-player'),button=$('benchmark-play'),status=$('benchmark-play-status')
  $('benchmark-watch').onclick=async()=>{status.textContent='正在打开作品页…';try{await api['benchmark-open'](profileId,videoId);status.textContent=''}catch(e){status.textContent=e.message}}
  const digButton=document.getElementById('benchmark-dig')
  if(digButton)digButton.onclick=()=>{$('production-modal').close();openRadarDig(profileId,videoId)}
  const active=()=>player.isConnected&&$('production-modal').open
  player.onerror=()=>{if(active()){status.textContent='当前视频无法播放，可重试或导入作品文件。';button.hidden=false;button.disabled=false}}
  button.onclick=async()=>{
    button.disabled=true;status.textContent='正在下载视频，下载完就能播放…'
    try{
      const url=await api['benchmark-play'](profileId,videoId)
      if(!active())return
      player.src=url
      button.hidden=true;status.textContent=''
      await player.play().catch(()=>{if(active()&&!player.error)status.textContent='请点击播放器中的播放键。'})
    }catch(e){if(active()){status.textContent=e.message;button.disabled=false}}
  }
}
document.getElementById('production-modal').addEventListener('close',()=>{
  const player=$('benchmark-player')
  if(player){player.onerror=null;player.pause();player.removeAttribute('src');player.load()}
})

function radarAddStatus(msg){$('benchmark-status').textContent=msg;const e=document.getElementById('benchmark-add-error');if(e)e.textContent=msg}
document.getElementById('radar-add-open').onclick=()=>{const d=document.getElementById('benchmark-add-dialog');radarAddStatus('');d.showModal();$('benchmark-url').focus()}
document.getElementById('benchmark-add-dialog').addEventListener('click',e=>{if(e.target.closest('[data-add-close]'))e.currentTarget.close()})
