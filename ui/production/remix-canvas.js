'use strict'
;(() => {
  const root='document'
  const escape=value=>esc(String(value??''))
  function sync(work,parts,topic,key){
    const b=work.remix??={nodes:[],active:root}
    const existing=new Map(b.nodes.map(n=>[n.id,n])),live=new Set()
    function add(id,parent,label,src,angle='',links=[]){
      live.add(id)
      let n=existing.get(id)
      if(!n){
        n={id,parent,label,src,angle};b.nodes.push(n)
        const note=links.map(l=>l.label).filter(Boolean).join(' → ')
        if(note){b.edgeNotes??={};b.edgeNotes[parent+'>'+id]=note}
        const styles={'曲线':'curve','圆角折线':'rounded','直角折线':'orthogonal','直线':'straight'}
        const style=styles[links.at(-1)?.style]
        if(style){b.edgeStyles??={};b.edgeStyles[parent+'>'+id]=style}
      }
      if(src?.ps?.length&&!n.src.paragraphs){
        const passages=topic(src.topicId)?.mapBook?.passages||[]
        n.src.paragraphs=src.ps.filter(i=>passages[i]).map(i=>({i,text:passages[i].text}))
      }
      n.label=label
      return n
    }
    add(root,null,work.title||'我的文案',null)
    for(const part of parts){
      const id=key(part)
      if(part.kind==='group'){
        add(id,root,part.angle,{group:part.id,by:part.by,title:part.title})
        for(const m of part.members){
          const src={topicId:part.sourceId,by:part.by,platform:part.platform,title:part.title,ps:m.ps,line:m.line,url:topic(part.sourceId)?.url,path:m.path,links:m.links}
          add(id+'/'+m.nodeId,m.parent?id+'/'+m.parent:id,m.label,src,m.angle||m.summary||m.label,m.links)
        }
      }else{
        const t=topic(part.id),src=part.kind==='own'?{ownId:part.id}:{
          topicId:t.id,by:t.by,path:part.path,url:t.url,platform:t.platform,title:t.title,ps:part.original?[]:(t.mapBook?.nodes.find(n=>n.id===part.nodeId)?.ps||[part.i]),line:part.line}
        add(id,root,part.label||part.role||part.angle,src,part.note??part.angle)
      }
    }
    for(const n of b.nodes)if(n.retained)live.add(n.id)
    for(const n of b.nodes){
      while(n.parent&&!live.has(n.parent))n.parent=existing.get(n.parent)?.parent||root
    }
    b.nodes=b.nodes.filter(n=>live.has(n.id))
    if(!live.has(b.active))b.active=b.nodes.find(n=>n.src&&!n.src.group)?.id||root
    return b
  }
  function walk(b){
    const result=[]
    function visit(parent,prefix){
      b.nodes.filter(n=>n.parent===parent).forEach((n,i)=>{
        const number=prefix?prefix+'.'+(i+1):String(i+1)
        result.push({n,number});visit(n.id,number)
      })
    }
    visit(root,'');return result
  }
  function units(b){
    return walk(b).filter(({n})=>!n.src.group).map(({n,number})=>{
      const s=n.src
      return {id:s.topicId||s.ownId,nodeId:n.id,parent:n.parent,label:n.label,angle:n.angle.trim()||n.label,line:s.line||'',original:!s.ps?.length,
        number,sourceTag:(s.ps||[]).map(i=>'P'+(i+1)).join('、'),source:structuredClone(s),relation:b.edgeNotes?.[n.parent+'>'+n.id]||''}
    })
  }
  function allowed(b,id,parent){
    if(id===root||id===parent)return false
    const n=b.nodes.find(n=>n.id===id)
    if(!n||n.parent===parent)return false
    const byId=new Map(b.nodes.map(n=>[n.id,n]))
    if(!byId.has(parent))return false
    for(let p=byId.get(parent);p;p=byId.get(p.parent))if(p.id===id)return false
    return true
  }
  function attach(container,b,{list,save,refresh,structureOnly=false,onSelection,workbench=false,referenceOnly=false,onPick}){
    const nodes=b.nodes,current=nodes.find(n=>n.id===b.active)||nodes[0],s=current.src
    const order=walk(b),numbers=new Map(order.map(({n,number})=>[n.id,number]))
    const tag=n=>n.id===root?'文案':n.src.group?(n.src.originalGroup?(n.joined?'融合段':'分组'):'参考组 · '+n.src.by):n.src.ps?.length?n.src.by+' · '+n.src.ps.map(i=>'P'+(i+1)).join('、'):'我的原创'
    const select=id=>{b.active=id;save();refresh();onPick?.(id)}
    function relocate(id,parent){
      if(!allowed(b,id,parent))return
      const n=nodes.find(n=>n.id===id)
      const old=n.parent+'>'+id,key=parent+'>'+id
      for(const table of [b.edgeNotes,b.edgeStyles])if(table&&Object.hasOwn(table,old)){table[key]=table[old];delete table[old]}
      n.parent=parent
      nodes.splice(nodes.indexOf(n),1);nodes.push(n)
      delete n.x;delete n.y
      b.reveal=true;select(id)
    }
    const button=n=>{
      const type=!n.src?'root':n.src.citation?'cite':n.src.group?'group':'paragraph'
      const caption=workbench?(type==='root'?(referenceOnly?'参考文档':'原创选题'):type==='cite'?'资料引用':(numbers.get(n.id)||'')+' '+(type==='group'?'分组':referenceOnly?'文档要点':'正文段落')):(numbers.get(n.id)||'')+' '+tag(n)
      return '<button class="fm-card fm-heading" data-kind="'+type+'" data-fm-node="'+escape(n.id)+'" aria-pressed="'+(current===n)+'" title="'+escape(n.label)+'"><small>'+escape(caption)+'</small><b>'+escape(workbench?n.label:freeMap.titlePreview(n.label))+'</b>'+(workbench&&n.angle&&n.angle!==n.label?'<span>'+escape(n.angle)+'</span>':'')+'</button>'
    }
    const tree=list?'<ol class="rm-order">'+order.map(({n,number})=>'<li data-indent="'+Math.min(5,number.split('.').length-1)+'"><button data-fm-node="'+escape(n.id)+'" aria-pressed="'+(current===n)+'"><small>'+escape(number)+' · '+escape(tag(n))+'</small><b>'+escape(n.src.group?n.label:n.angle||n.label)+'</b></button></li>').join('')+'</ol>':
      freeMap.canvasPanel(nodes.map(button).join(''),'',b,false)
    const dest=nodes.filter(n=>n.id===current.parent||allowed(b,current.id,n.id))
    const parentUI=current.id===root?'':'<label>挂到哪个节点下<select id="rm-parent">'+dest.map(n=>'<option value="'+escape(n.id)+'" '+(n.id===current.parent?'selected':'')+'>'+escape((numbers.get(n.id)||'')+' '+n.label)+'</option>').join('')+'</select></label>'
    const siblings=nodes.filter(n=>n.parent===current.parent),idx=siblings.indexOf(current)
    const sourceUI=s?.topicId?'<section class="rm-source"><h3>原始出处</h3><b>'+escape(s.by)+' · '+escape(s.platform)+'</b><p>《'+escape(s.title)+'》 '+escape((s.ps||[]).map(i=>'P'+(i+1)).join('、'))+'</p>'+(s.line?'<blockquote>'+escape(s.line)+'</blockquote>':'')+
      (s.paragraphs?.some(p=>p.text!==s.line)?'<details><summary>查看完整旁白段落</summary>'+s.paragraphs.map(p=>'<p>P'+(p.i+1)+' · '+escape(p.text)+'</p>').join('')+'</details>':'')+
      (s.path?'<details><summary>原参考层级与连线</summary><p>'+escape(s.path.join(' › '))+'</p>'+((s.links||[]).filter(l=>l.label).map(l=>'<p>'+escape(l.label)+'</p>').join(''))+'</details>':'')+'</section>':''
    container.innerHTML='<div class="rm-layout"><section class="rm-board">'+tree+'</section><aside class="rm-detail"><small>'+escape((numbers.get(current.id)||'')+' '+tag(current))+'</small><h3>'+escape(current.label)+'</h3>'+parentUI+
      (current.id!==root?'<div class="rm-sequence"><span>同级顺序</span><button class="btn" data-rm-shift="-1" '+(idx<=0?'disabled':'')+'>上移</button><button class="btn" data-rm-shift="1" '+(idx>=siblings.length-1?'disabled':'')+'>下移</button></div>':'')+
      (current.pendingTransition?'<section class="rm-source"><h3>我的切入点</h3><p>'+escape(current.angle)+'</p><small>返回写文案时生成这段过渡</small></section>':'')+
      (s&&!s.group&&!structureOnly?'<label>我的切入点<textarea id="rm-angle" maxlength="4000" rows="4">'+escape(current.angle)+'</textarea></label>':'')+sourceUI+
      (s?.group&&!structureOnly?'<p>'+escape(s.by)+' · 《'+escape(s.title)+'》</p><button class="flow-link" data-remove-group="'+escape(s.group)+'">从本篇移出参考组</button>':'')+'</aside></div>'
    container.querySelectorAll('[data-fm-node]').forEach(el=>el.onclick=()=>{if(!el.dataset.dragged)select(el.dataset.fmNode)})
    const input=container.querySelector('#rm-angle')
    if(input)input.oninput=()=>{current.angle=input.value;save();if(list){const active=container.querySelector('.rm-order [aria-pressed=true] b');active.textContent=input.value||current.label}}
    const parent=container.querySelector('#rm-parent')
    if(parent){for(const opt of [...parent.options]){const dest=nodes.find(n=>n.id===opt.value)
      if(workbench&&(dest?.src?.citation||(current.src?.citation&&(!dest?.src||dest.src.group))))opt.remove()}
      parent.onchange=()=>relocate(current.id,parent.value)}
    container.querySelectorAll('[data-rm-shift]').forEach(btn=>btn.onclick=()=>{
      const other=siblings[idx+Number(btn.dataset.rmShift)],a=nodes.indexOf(current),z=nodes.indexOf(other)
      if(z<0)return
      ;[nodes[a],nodes[z]]=[nodes[z],nodes[a]]
      save();refresh()
    })
    if(!list){
      freeMap.mountViewport(container.querySelector('.fm-viewport'),b,save,null,{allowed:(id,parent)=>{
        if(referenceOnly)return false
        if(workbench){const child=nodes.find(n=>n.id===id),owner=nodes.find(n=>n.id===parent);if(owner?.src?.citation||(child?.src?.citation&&(!owner?.src||owner.src.group)))return false}
        return allowed(b,id,parent)
      },move:relocate,onSelection,workbench,referenceOnly})
      container.querySelector('.fm-nav small').textContent=onSelection?'拖空白处框选两段 · 滚轮缩放':'拖到另一节点上重新连线，拖到空白处调整位置'
    }
  }
  window.remixCanvas={sync,walk,units,attach}
})()
