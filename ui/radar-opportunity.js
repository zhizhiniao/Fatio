'use strict';

const radarOpportunity = (() => {
const zoneNames = { opportunity:'高潜力', crowded:'换角度做', niche:'小范围试', low:'暂缓', pending:'待验证' };
const busy = new Set();
const goalLabel = { grow: '涨粉', long: '收藏与复用', conv: '转化' };
const tabName = { today:'选题库', adopted:'评价为采用', later:'稍后', out:'已淘汰' };
let selected, mapOpen = true, trial = null;
let indexed = new Map();
let group = 'all';
const changing = new Set();
const root = document.querySelector('#radar-root');
const dialog = document.querySelector('#rd-opportunity-dialog');
function assessment(c) {
  const a = c.opportunity?.purpose === c.purpose ? c.opportunity : null;
  const plotted = [a?.x, a?.y].every(n => Number.isInteger(n) && n >= 0 && n <= 100);
  const x = plotted ? a.x : null, y = plotted ? a.y : null;
  const key = !plotted ? 'pending' : y >= 50 ? (x >= 50 ? 'opportunity' : 'crowded') : (x >= 50 ? 'niche' : 'low');
  return { x, y, key, name:zoneNames[key], source:a?.source, short:a?.short || c.title.slice(0,12),
    why:a?.why || '这张卡还没有针对当前内容目标的象限判断。',
    next:a?.next || '点「AI 判断落点」，结合原作、同平台样本和痛点原话进行预判。' };
}
function currentCards() {
  if (radar.tab === 'today') return ['grow','long','conv','bench'].flatMap(k=>radar.today[k]);
  if (radar.tab === 'out') return [...radar.lists.out,...radar.lists.rejected];
  return radar.lists[radar.tab] || [];
}
function decorate(id) {
  const item = indexed.get(id), el = root.querySelector('[data-card="'+CSS.escape(id)+'"]');
  if (!item || !el || el.querySelector('[data-locate]')) return;
  const {card:c,index} = item, a = assessment(c);
  el.tabIndex = -1;
  el.classList.toggle('fx-chosen',id === selected);
  const chip = document.createElement('button');
  chip.className = 'fx-locate'; chip.dataset.zone = a.key; chip.dataset.locate = id;
  chip.setAttribute('aria-label','在象限图定位，第 '+(index+1)+' 张，'+a.name);
  chip.innerHTML = '<i class="fx-mini" aria-hidden="true">'+(a.x===null?'<b>?</b>':'<em></em>')+'</i><span>'+a.name+'</span><small>图中 '+String(index+1).padStart(2,'0')+'</small>';
  const dot = chip.querySelector('em');
  if(dot){dot.style.left=a.x+'%';dot.style.bottom=a.y+'%';}
  el.querySelector('.rd-card-copy h3').before(chip);
  toolsForCard(el,c);
}
function point(c,i) {
  const a=assessment(c);
  if (a.x===null) return '';
  return '<button class="fx-point" data-point="'+rEsc(c.id)+'" aria-pressed="'+(c.id===selected)+'" aria-label="查看第 '+(i+1)+' 张卡，'+rEsc(c.title)+'，'+a.name+'" title="'+rEsc(c.title)+'" data-zone="'+a.key+'"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+rEsc(a.short)+'</span></button>';
}
function visibleCards() {
  return radar.tab==='today' && group!=='all' ? radar.today[group] || [] : currentCards();
}
function panel(c) {
  if(!c)return '';
  const a=assessment(c), index=indexed.get(c.id).index;
  const groupName=radar.tab==='today' && ['grow','long','conv','bench'].find(k=>radar.today[k].some(card=>card.id===c.id));
  const label=groupName==='bench'?'候补':groupName?RPUR[groupName].s+' #'+(radar.today[groupName].findIndex(card=>card.id===c.id)+1):tabName[radar.tab];
  const accepted=Boolean(c.acceptedAdvice && c.acceptedAdvice===c.opportunity?.next && c.opportunity?.purpose===c.purpose);
  const listed=radar.poolIds.has(c.id);
  const location='<p class="fx-card-location"><strong data-zone="'+a.key+'">'+a.name+'</strong>　图中 '+String(index+1).padStart(2,'0')+'</p>';
  const advice='<details class="rd-why fx-advice" open><summary>象限判断与下一步</summary><p>'+rEsc(a.why)+'</p><p><b>'+(accepted?'已采纳的下一步':'下一步')+'</b>　'+rEsc(a.next)+'</p></details>'+
    '<div class="fx-actions"><button class="outline" data-assess="'+rEsc(c.id)+'" '+(busy.has(c.id)?'disabled':'')+'>'+(busy.has(c.id)?'判断中…':a.source?'AI 重新判断':'AI 判断落点')+'</button></div>';
  const disabled=changing.has(c.id)?' disabled':'';
  const stage=radar.progress.get(c.id)?.stage;
  const actions='<div class="fx-decisions" aria-label="当前选题操作"><small>'+ (stage||'已入选 '+radar.poolIds.size+' 张') +'</small>'+
    '<button class="outline" data-advice aria-pressed="'+accepted+'" '+(!c.opportunity?.next || a.x===null?'disabled':disabled)+' title="'+(accepted?'撤销采纳':'采纳这张卡的下一步建议')+'">'+(accepted?'已采纳建议':'采纳建议')+'</button>'+
    (stage==='制作中'||stage==='已发布' ? radarFollow.action(c) :
    '<button class="primary" data-shortlist aria-pressed="'+listed+'"'+disabled+' title="'+(listed?'撤销本次入选':'加入选题池')+'">'+(listed?'已入选选题':'入选选题')+'</button>')+'</div>';
  return radarCard(c,label,radar.tab,{location,advice,actions});
}
function overview() {
  const cards=visibleCards(),chosen=cards.find(c=>c.id===selected), pending=cards.filter(c=>assessment(c).x===null);
  const options=cards.map(c=>'<option value="'+rEsc(c.id)+'" '+(c.id===selected?'selected':'')+'>'+String(indexed.get(c.id).index+1).padStart(2,'0')+' · '+rEsc(c.title)+'</option>').join('');
  const grid='<div class="fx-chart"><div class="fx-y">↑ 内容目标达成潜力 <span>发布前预判 · 点图查看原卡</span></div><div class="fx-field" role="group" aria-label="选题分布"><div class="fx-quads"><div>换角度做</div><div>高潜力</div><div>暂缓</div><div>小范围试</div></div>'+cards.map(c=>point(c,indexed.get(c.id).index)).join('')+'</div><div class="fx-x"><span>做法常见</span><strong>做法差异化 →</strong><span>做法独特</span></div></div>';
  const filters=radar.tab==='today' && mapOpen ? '<div class="fx-filters">'+Object.entries({all:'全部',grow:'涨粉推荐',long:'长期推荐',conv:'转化推荐',bench:'候补'}).map(([k,name])=>{
    const count=k==='all'?indexed.size:radar.today[k].length;
    return count?'<button data-fx-group="'+k+'" aria-pressed="'+(group===k)+'">'+name+' '+count+'</button>':'';
  }).join('')+'</div>':'';
  const controls='<label class="fx-select">查看选题<select data-select-card aria-label="查看选题">'+options+'</select></label><button class="outline" data-step="-1" aria-label="上一个选题">‹</button><button class="outline" data-step="1" aria-label="下一个选题">›</button>';
  const queue=pending.slice(0,8).map(c=>'<button class="fx-queue-item" data-pending="'+rEsc(c.id)+'" aria-pressed="'+(selected===c.id)+'">'+String(indexed.get(c.id).index+1).padStart(2,'0')+' '+rEsc(assessment(c).short)+'</button>').join('');
  return '<section class="fx-board" aria-label="选题机会象限"><header class="fx-head"><h2>选题机会象限</h2><span class="fx-summary">'+tabName[radar.tab]+' · '+(cards.length-pending.length)+' 张已落点'+(pending.length?' · '+pending.length+' 张待验证':'')+'</span>'+filters+'<div class="fx-head-actions"><button data-method class="fx-quiet">判断口径</button><button data-fold class="outline" aria-expanded="'+mapOpen+'">'+(mapOpen?'收起':'展开')+'象限</button></div></header>'+
    (mapOpen && chosen?'<div class="fx-body">'+grid+'<div class="fx-side"><div class="fx-pick">'+controls+'</div>'+panel(chosen)+'</div></div>':'')+
    (queue && mapOpen?'<div class="fx-queue"><strong>待验证</strong>'+queue+'</div>':'')+
    (!chosen && mapOpen?'<p class="fx-empty">本组还没有候选卡。</p>':'')+'</section>';
}
function toolsForCard(el,c) {
  const foot=el.querySelector('.rd-foot');
  if(c.feedbackId)foot.insertAdjacentHTML('beforeend','<button class="outline fx-history" data-history="'+rEsc(c.id)+'">我的打分</button>');
  foot.insertAdjacentHTML('beforeend','<button class="outline fx-history" data-trial="'+rEsc(c.id)+'">试打分</button>');
}
function refreshBoard() {
  const cards=visibleCards();
  if(!cards.some(c=>c.id===selected))selected=cards[0]?.id;
  const old=root.querySelector('.fx-board');
  if(old)old.outerHTML=overview();
  else root.querySelector('.rd-tabs').insertAdjacentHTML('afterend',overview());
  const card=root.querySelector('.fx-inspected');
  if(card)toolsForCard(card,indexed.get(selected).card);
  placePoints();
}
function mount() {
  if(radar.tab==='log')return;
  const cards=currentCards();
  indexed=new Map(cards.map((card,index)=>[card.id,{card,index}]));
  if(radar.tab!=='today'||!radar.today[group]?.length)group='all';
  refreshBoard();
  if(!mapOpen)for(const c of cards)decorate(c.id);
}
function updateCard(id) {
  const el=root.querySelector('.fx-inspected');
  if(!el||el.dataset.card!==id)return;
  const top=el.querySelector('.fx-card-scroll').scrollTop, c=indexed.get(id).card;
  el.outerHTML=panel(c);
  const next=root.querySelector('.fx-inspected');
  toolsForCard(next,c);
  next.querySelector('.fx-card-scroll').scrollTop=top;
}
function placePoints() {
  const field=root.querySelector('.fx-field');
  if(!field || !field.clientWidth)return;
  field.querySelectorAll('.fx-leader,.fx-anchor').forEach(el=>el.remove());
  const w=field.clientWidth,h=field.clientHeight,nodes=[...field.querySelectorAll('[data-point]')],placed=[];
  const size=Math.min(30,Math.max(w<400?16:22,w*.035)),gap=size+4;
  for(const el of nodes){
    const a=assessment(indexed.get(el.dataset.point).card), ax=w*a.x/100, ay=h*(100-a.y)/100;
    const left=(a.x>=50?w/2:0)+size/2+1,right=(a.x>=50?w:w/2)-size/2-1;
    const top=(a.y<50?h/2:0)+size/2+1,bottom=(a.y<50?h:h/2)-size/2-1;
    let position;
    for(let ring=0;ring<18&&!position;ring++){
      const radius=ring*gap*.42, samples=Math.max(1,Math.ceil(2*Math.PI*radius/(gap*.46)));
      for(let j=0;j<samples;j++){
        const angle=2*Math.PI*j/samples-Math.PI/2;
        const x=Math.min(right,Math.max(left,ax+radius*Math.cos(angle))),y=Math.min(bottom,Math.max(top,ay+radius*Math.sin(angle)));
        if(placed.every(p=>Math.hypot(x-p.x,y-p.y)>=gap-.2)){position={x,y};break;}
      }
    }
    const p=position||{x:ax,y:ay};placed.push(p);
    el.style.left=p.x+'px';el.style.top=p.y+'px';el.style.setProperty('--point-size',size+'px');
    const dist=Math.hypot(p.x-ax,p.y-ay);
    if(dist>size*.6){
      const line=document.createElement('i'),anchor=document.createElement('i');
      line.className='fx-leader';anchor.className='fx-anchor';
      for(const mark of [line,anchor]){mark.dataset.zone=a.key;mark.style.left=ax+'px';mark.style.top=ay+'px';field.append(mark);}
      line.style.width=dist+'px';line.style.transform='rotate('+Math.atan2(p.y-ay,p.x-ax)+'rad)';
    }
  }
  const frame=field.getBoundingClientRect(), blocked=nodes.map(b=>b.getBoundingClientRect());
  for(const b of nodes){
    const label=b.querySelector('span');label.hidden=true;
    if(frame.width<330 && b.dataset.point!==selected)continue;
    for(const side of ['right','left','below','above']){
      b.dataset.side=side;label.hidden=false;const box=label.getBoundingClientRect();
      if(box.left<frame.left+3||box.right>frame.right-3||box.top<frame.top||box.bottom>frame.bottom||blocked.some(r=>box.left<r.right+2&&box.right>r.left-2&&box.top<r.bottom+1&&box.bottom>r.top-1)){label.hidden=true;continue;}
      blocked.push(box);break;
    }
  }
}
function pick(id){
  if(!indexed.has(id))return;
  selected=id;
  if(!mapOpen){mapOpen=true;group='all';renderRadar();return;}
  root.querySelector('[data-select-card]').value=id;
  for(const el of root.querySelectorAll('[data-point],[data-pending]'))el.setAttribute('aria-pressed',(el.dataset.point||el.dataset.pending)===id);
  const el=root.querySelector('.fx-inspected'),c=indexed.get(id).card;
  el.outerHTML=panel(c);toolsForCard(root.querySelector('.fx-inspected'),c);
}
async function decide(b){
  const id=b.closest('[data-card]').dataset.card,c=indexed.get(id).card;
  if(changing.has(id))return;
  const wasAccepted=Boolean(c.acceptedAdvice && c.acceptedAdvice===c.opportunity?.next);
  changing.add(id);updateCard(id);
  try{
    if(b.hasAttribute('data-advice')){
      c.acceptedAdvice=await api['radar-advice'](id,c.opportunity.next,!wasAccepted);
      await syncRadarRecord(c);
    }
    else {
      await radarPoolSelection(c,!radar.poolIds.has(id));
      if(selected===id)group='all';
      await loadRadar();
    }
  }catch(err){toast(err.message);}
  finally{changing.delete(id);updateCard(id);}
}
function show(html,title) {
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('.fx-dialog-body').innerHTML=html;
  if(!dialog.open)dialog.showModal();
}
async function history(c) {
  const f=await api['radar-feedback-for'](c.id);
  if(!f)return toast('这张卡尚无人工打分');
  const w=f.weights;
  show('<h3>'+rEsc(c.title)+'</h3><p>当时的决定 · '+RDEC[f.decision]+'　'+rEsc((f.reasons||[]).join('、'))+'</p><table class="rd-table"><thead><tr><th>维度</th><th>AI 评分</th><th>我的评分</th><th>当时权重</th></tr></thead><tbody>'+RDIMS.map(([k,n])=>'<tr><td>'+n+'</td><td>'+rEsc(f.ai[k]??'—')+'</td><td>'+rEsc(f.mine[k]??'—')+'</td><td>'+rEsc(w[k]??'—')+'%</td></tr>').join('')+'</tbody></table>'+(f.note?'<p>我的备注 · '+rEsc(f.note)+'</p>':''),'我的打分');
}
function method() {
  show('<p><b>往右，做法更有区别。</b> 看同类选题里，你能否交付自己的实测、对照、账本或其他可复用成果。</p><p><b>往上，更可能达成这张卡的目标。</b> 涨粉看关注理由，长期内容看收藏与复用，转化看目标用户是否愿意继续咨询。</p><p>正式雷达的总分沿用契合度、爆款证据、痛点强度及各自权重。图上注明编辑或 AI 的发布前预判，参考原话、建议做法及同类作品。爆款倍数只说明原作与该作者历史作品的互动差距。</p><p>正式推荐取近 7 个自然日的卡片。同一原作只占一席，优先分给不同博主。候补仍可查看和采用。「高潜力」是象限预判，不代表已入选或已验证。改变内容目的后可重新判断，发布后用实际关注、收藏或咨询复核。</p>','象限的判断口径');
}
function renderTrial() {
  show(radarEval(trial.card,trial.draft),'试打分');
  dialog.querySelector('.rd-evhead span').textContent='对照原卡评分，本次试评只在此窗口生效。';
  dialog.querySelector('[data-rd="submit"]').textContent='查看试评结果';
}
dialog.addEventListener('close',()=>{trial=null;});
dialog.addEventListener('click',e=>{
  const b=e.target.closest('[data-rd]');
  if(!b||!trial)return;
  e.stopPropagation();
  const {card:c,draft:m}=trial;
  switch(b.dataset.rd){
    case 'agree':for(const [k] of RDIMS)m[k]=RLvOf(c.scores[k]);break;
    case 'lv':m[b.dataset.dim]=Number(b.dataset.lv);break;
    case 'pur':m.purpose=b.dataset.pur;break;
    case 'dec':m.dec=b.dataset.dec;m.r=[];break;
    case 'reason':{const reasons=new Set(m.r);if(!reasons.delete(b.dataset.r))reasons.add(b.dataset.r);m.r=[...reasons];break;}
    case 'cancel':dialog.close();return;
    case 'submit':{
      const purpose=m.purpose||c.purpose,w=radar.std.data.weights[purpose];
      const total=Math.round(RDIMS.reduce((n,[k])=>n+RLV[m[k]][1]*w[k]/100,0));
      show('<h3>'+rEsc(c.title)+'</h3><p>'+RPUR[purpose].n+' · 本次试评 '+total+' 分 · '+RDEC[m.dec]+'</p><table class="rd-table"><thead><tr><th>维度</th><th>原卡 AI</th><th>本次试评</th><th>权重</th></tr></thead><tbody>'+RDIMS.map(([k,n])=>'<tr><td>'+n+'</td><td>'+rEsc(c.scores[k])+'</td><td>'+RLV[m[k]][1]+'</td><td>'+w[k]+'%</td></tr>').join('')+'</tbody></table>','试评结果');return;
    }
    default:return;
  }
  renderTrial();
});
dialog.addEventListener('input',e=>{if(trial && e.target.hasAttribute('data-rd-note')){e.stopPropagation();trial.draft.note=e.target.value;}});
async function assess(id) {
  if(busy.has(id))return;
  busy.add(id);refreshBoard();
  try {
    await api['radar-opportunity'](id);
    await loadRadar();
  } catch(err){toast(err.message);}
  finally{busy.delete(id);if(radar.tab!=='log' && root.querySelector('.fx-board'))refreshBoard();}
}
root.addEventListener('change',ev=>{if(ev.target.matches('[data-select-card]'))pick(ev.target.value);});
root.addEventListener('click',async e=>{
  const b=e.target.closest('button');
  if(!b)return;
  const d=b.dataset;
  if(d.point||d.pending||d.locate)return pick(d.point||d.pending||d.locate);
  if(b.hasAttribute('data-advice')||b.hasAttribute('data-shortlist'))return decide(b);
  if(d.fxGroup){group=d.fxGroup;refreshBoard();root.querySelector('[data-fx-group="'+group+'"]')?.focus({preventScroll:true});return;}
  if(d.step){
    const cards=visibleCards(),i=cards.findIndex(c=>c.id===selected);
    return pick(cards[(i+Number(d.step)+cards.length)%cards.length].id);
  }
  if(d.assess)return assess(d.assess);
  if(d.history){try{await history(radarFind(d.history));}catch(err){toast(err.message);}return;}
  if(d.trial){trial={card:radarFind(d.trial),draft:{}};renderTrial();return;}
  if(b.hasAttribute('data-method'))return method();
  if(b.hasAttribute('data-fold')){mapOpen=!mapOpen;renderRadar();root.querySelector('[data-fold]').focus({preventScroll:true});}
});
new ResizeObserver(()=>{if(!root.closest('[hidden]'))placePoints();}).observe(root);
function locate(c){
  group='all';mapOpen=true;selected=c.id;
  radar.tab=['out','rejected'].includes(c.status)?'out':c.status;
  renderRadar();
  root.querySelector('.fx-inspected')?.scrollIntoView({block:'nearest'});
}
return { mount, decorate, updateCard, locate, isOpen:()=>mapOpen };
})();
