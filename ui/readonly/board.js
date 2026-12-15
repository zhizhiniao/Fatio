'use strict'
const $=id=>document.getElementById(id),fmt=n=>n==null?'—':n.toLocaleString('zh-CN'),time=t=>t?new Date(t).toLocaleString('zh-CN'):'未记录'
let token=sessionStorage.getItem('fatio.readonly') || '',busy=false
if(location.hash){const value=location.hash.slice(1);history.replaceState(null,'',location.pathname);if(/^[\w-]{43}$/.test(value)){token=value;sessionStorage.setItem('fatio.readonly',token)}}
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function render(data){
 const root=$('board');root.replaceChildren()
 for(const [name,b] of [['本机工作台',data.local],[data.external?.name,data.external]]){
  if(!b)continue
  const s=el('section',null,'source'),head=el('div',null,'source-head');head.append(el('h2',name),el('span','快照 '+time(b.exported_at),'meta'));s.append(head)
  if(b.stale||b.metrics_stale||b.sync_failed)s.append(el('p',(b.sync_failed?'外部同步失败，保留此前快照。':'')+(b.stale?'这份快照已超过48小时。':'')+(b.metrics_stale?'指标过期或缺少各项采样时间。':''),'notice'))
  const stats=el('div',null,'stats')
  for(const [label,value,note] of [['账号',b.summary.accounts,'有效账号'],['作品',b.summary.works,'已登记作品'],['粉丝',b.summary.followers.value,'合计非去重 · '+b.summary.followers.known+'/'+b.summary.followers.total+'账号已知']]){const n=el('div',null,'stat');n.append(el('small',label),el('strong',fmt(value),'number'),el('small',note));stats.append(n)}
  s.append(stats,el('p','任务：'+(Object.entries(b.summary.jobs).map(([k,v])=>({queued:'排队',waiting:'待本人审核',uncertain:'待核对回执',published:'已发表',recorded:'已登记',failed:'失败',cancelled:'已取消'}[k]||k)+' '+v).join(' · ')||'暂无任务'),'meta'))
  if(!b.accounts.length)s.append(el('p','暂无账号或作品。缺数据时不会显示为0。','empty'))
  for(const a of b.accounts){const card=el('section',null,'account'),h=el('div',null,'account-head');h.append(el('h3',a.display_name+' · '+a.platform),el('span','粉丝 '+fmt(a.followers),'meta'));card.append(h,el('p','粉丝核对 '+time(a.followers_checked_at)+' · 7天变化 '+fmt(a.weekly_change),'meta'))
   for(const w of a.works){const item=el('article',null,'work'),title=el(w.url?'a':'span',w.title||'未命名作品');if(w.url){title.href=w.url;title.target='_blank';title.rel='noreferrer noopener'}item.append(title,el('div',w.visibility+' · 发表 '+time(w.posted_at),'meta'))
    const metrics=el('div',null,'metrics');for(const [k,label] of [['views',w.views_meaning],['likes','赞'],['comments','评论'],['shares','分享'],['collects','收藏']]){const t=w.latest_observed_at?.[k],old=t==null||Date.now()-t>48*3600000;const n=el('span',label+' '+fmt(w.latest?.[k])+(old?' · 时间待核对':''));n.title='该项采样 '+time(t);metrics.append(n)}item.append(metrics);if(w.quality.length)item.append(el('p','质量标记：'+w.quality.join('、'),'meta'));card.append(item)}
   if(!a.works.length)card.append(el('p','尚无已读取作品','meta'));s.append(card)
  }root.append(s)
 }if(data.conversion){const section=el('section',null,'source');section.append(el('h2','产品转化'));const result=el('div');result.id='conversion-result';result.innerHTML=FatioConversions.html(data.conversion);section.append(result);root.append(section)}if(data.external_error&&!data.external)root.append(el('p','外部快照尚未读取成功，请在桌面端检查。','notice'))
}
function logout(message='已退出'){token='';sessionStorage.removeItem('fatio.readonly');$('board').replaceChildren();$('login').hidden=false;$('refresh').hidden=$('logout').hidden=true;$('status').textContent=message}
async function load(){
 if(busy||!token)return;busy=true;$('status').textContent='正在读取快照…'
 try{const r=await fetch('/api/board',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(10000)});if(r.status===401||r.status===403){logout('口令失效，请重新连接');return}if(!r.ok)throw Error('read failed');const d=await r.json();render(d);$('login').hidden=true;$('refresh').hidden=$('logout').hidden=false;$('status').textContent='已连接 · 查看时间 '+time(d.local.served_at)+'，采样时间见各项数据'}catch{$('status').textContent='暂时无法连接；已有内容保持原快照时间，请检查电脑和网络'}finally{busy=false}
}
$('login-form').onsubmit=e=>{e.preventDefault();token=$('token').value.trim();$('token').value='';sessionStorage.setItem('fatio.readonly',token);load()}
$('refresh').onclick=load;$('logout').onclick=()=>logout();setInterval(()=>{if(!document.hidden)load()},60000);load()
