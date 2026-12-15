'use strict'
;(() => {
  const e=s=>esc(String(s??''))
  const idea=n=>n.note?.trim()||n.angle||n.label||''
  function generatedText(n){
    const angle=idea(n)
    if(n.kind==='own'||n.original)return angle
    return angle+(/[。！？?]$/.test(angle)?'':'。')+'参考里有这样一句话：“'+n.line+'”'
  }
  function units(d){
    return (d.chosenNodes||[]).flatMap((n,index)=>{
      if(n.kind!=='group')return [{...n,number:n.number||String(index+1)}]
      const numbers=new Map(),counts=new Map()
      return n.members.map(m=>{
        const count=(counts.get(m.parent)||0)+1;counts.set(m.parent,count)
        const number=(numbers.get(m.parent)||String(index+1))+'.'+count;numbers.set(m.nodeId,number)
        return {id:n.sourceId,nodeId:n.id+'/'+m.nodeId,label:m.label,angle:m.angle||m.label,line:m.line,original:!m.ps.length,number,
          source:{by:n.by,title:n.title,platform:n.platform,ps:m.ps,line:m.line},sourceTag:m.ps.map(i=>'P'+(i+1)).join('、'),relation:m.links.filter(l=>l.label).map(l=>l.label).join(' → ')}
      })
    })
  }
  function outline(us,topic){
    return us.map(n=>n.number+' '+(n.label?n.label+' · ':'')+idea(n)+(n.relation?'〔'+n.relation+'〕':'')+
      (n.original||n.kind==='own'?' · 我的原创':' · '+(n.source?.by||topic(n.id)?.by||'参考')+' '+(n.sourceTag||''))).join('\n')
  }
  function record(text,index,unit){
    return {id:crypto.randomUUID(),text,unit:index,angle:unit?idea(unit):'',after:'\n\n'}
  }
  function initial(d,us){
    const rows=us.map((u,i)=>record(generatedText(u),i,u))
    if(d.angle!==idea(d.chosenNodes[0]))rows.unshift({...record(d.angle,null,null),angle:d.angle,lead:true})
    rows.at(-1).after=''
    return rows
  }
  function join(rows){return rows.map(p=>p.text+p.after).join('')}
  function ensure(d){
    if(d.paragraphs)return true
    if(!d.chosenNodes?.length)return false
    const us=units(d),baseline=initial(d,us)
    if(join(baseline)===d.body){d.paragraphs=baseline;return true}
    // Preserve edited legacy text and its exact separators. Only identify unique exact matches.
    const chunks=d.body.split(/((?:\r?\n[ \t]*){2,})/)
    const bodies=chunks.filter((_,i)=>i%2===0)
    d.paragraphs=bodies.map((text,i)=>{
      const matches=baseline.filter(p=>p.text===text)
      const row=matches.length===1&&bodies.filter(v=>v===text).length===1?matches[0]:record(text,null,null)
      row.after=chunks[2*i+1]||'';return row
    })
    return true
  }
  // Store the paragraph-to-node link before any order changes, including for older drafts.
  function bindNodes(d){
    const us=units(d),ids=new Set()
    for(const [i,u] of us.entries()){
      if(!u.nodeId||ids.has(u.nodeId))u.nodeId='draft-node-'+i+'-'+u.id
      ids.add(u.nodeId)
    }
    d.paragraphs.forEach(p=>{
      if(!p.nodeId&&us[p.unit])p.nodeId=us[p.unit].nodeId
    })
    if(!d.frameworkTree?.length){
      const nodes=[{id:'document',parent:null,label:d.title||'我的文案',src:null,angle:''}]
      const byNumber=new Map(us.map(u=>[u.number,u.nodeId]))
      for(const u of us){
        const parentNumber=u.number.split('.').slice(0,-1).join('.')
        const src=u.source||{topicId:u.original?null:u.id,by:'',ps:[],line:u.line||''}
        nodes.push({id:u.nodeId,parent:byNumber.get(parentNumber)||'document',label:u.label||idea(u),angle:idea(u),src})
      }
      d.frameworkTree=nodes
    }
    return us
  }
  function orderedDraft(d,book,topic){
    const old=bindNodes(d),byId=new Map(old.map(u=>[u.nodeId,u])),next=[]
    for(const {n,number} of remixCanvas.walk(book)){
      const u=byId.get(n.id)
      if(u)next.push({...u,parent:n.parent,number,relation:book.edgeNotes?.[n.parent+'>'+n.id]||''})
    }
    if(next.length!==old.length)return
    const rank=new Map(next.map((u,i)=>[u.nodeId,i]))
    const rows=d.paragraphs,linked=rows.filter(p=>rank.has(p.nodeId)).sort((a,b)=>rank.get(a.nodeId)-rank.get(b.nodeId))
    // Unlinked handwritten passages keep their slots. Preserve the separators at each boundary.
    const separators=rows.map(p=>p.after)
    let cursor=0
    d.paragraphs=rows.map((p,i)=>{
      const row=rank.has(p.nodeId)?linked[cursor++]:p
      if(rank.has(row.nodeId))row.unit=rank.get(row.nodeId)
      row.after=separators[i];return row
    })
    d.chosenNodes=next;d.body=join(d.paragraphs);d.outline=outline(next,topic)
  }
  function framePath(d,u){
    if(!u)return []
    const nodes=new Map((d.frameworkTree||[]).map(n=>[n.id,n])),out=[]
    let n=nodes.get(u.nodeId)
    while(n){out.unshift(n.label);n=nodes.get(n.parent)}
    return out.length?out:[u.label||u.angle]
  }
  function removeFromFrame(d,book,topic){
    const nodes=book.nodes,node=nodes.find(n=>n.id===book.active)
    if(!node?.src||node.src.group)return
    const us=bindNodes(d),rows=d.paragraphs
    const matching=rows.filter(p=>p.nodeId===node.id)
    const row=matching.find(p=>p.id===d.activeParagraph)||matching[0]
    const children=nodes.filter(n=>n.parent===node.id)
    const index=nodes.indexOf(node),rowIndex=rows.indexOf(row)
    const entry={node,unit:us.find(u=>u.nodeId===node.id),row,index,rowIndex,
      nextSibling:nodes.slice(index+1).find(n=>n.parent===node.parent)?.id,
      nextRow:rows[rowIndex+1]?.id,children:children.map(n=>n.id),detached:[],edges:{}}
    // Promote direct children in place so removing a heading preserves reading order.
    book.nodes=nodes.flatMap(n=>n===node?children:children.includes(n)?[]:[n])
    for(const child of children)child.parent=node.parent
    for(const field of ['edgeNotes','edgeStyles']){
      const edges=book[field]||{},removed={}
      for(const key of [node.parent+'>'+node.id,...children.map(n=>node.id+'>'+n.id)]){
        if(Object.hasOwn(edges,key)){removed[key]=edges[key];delete edges[key]}
      }
      entry.edges[field]=removed
    }
    if(row){
      rows.splice(rowIndex,1)
      if(rowIndex===rows.length&&rows.length){
        entry.tail={id:rows.at(-1).id,after:rows.at(-1).after}
        rows.at(-1).after=row.after
      }
      for(const p of matching.filter(p=>p!==row)){entry.detached.push(p.id);delete p.nodeId;p.unit=null}
      d.activeParagraph=(rows[rowIndex]||rows.at(-1))?.id
    }
    ;(d.deletedSegments??=[]).push(entry)
    d.frameworkTree=book.nodes;d.chosenNodes=us.filter(u=>u.nodeId!==node.id)
    book.active=rows.find(p=>p.id===d.activeParagraph)?.nodeId||node.parent
    book.reveal=true
    orderedDraft(d,book,topic)
  }
  function undoRemoval(d,book,topic){
    const entry=d.deletedSegments?.pop()
    if(!entry)return
    const {node,row,unit}=entry,nodes=book.nodes
    if(entry.merge){
      const {first,label}=entry.merge,at=d.paragraphs.findIndex(p=>p.id===first.id)
      if(at>=0)d.paragraphs[at]=first
      const firstNode=nodes.find(n=>n.id===first.nodeId)
      if(firstNode){firstNode.label=label;firstNode.angle=entry.merge.nodeAngle}
      const firstUnit=d.chosenNodes.find(u=>u.nodeId===first.nodeId)
      if(firstUnit)Object.assign(firstUnit,entry.merge.unit)
    }
    if(!nodes.some(n=>n.id===node.parent))node.parent='document'
    const promoted=nodes.filter(n=>entry.children.includes(n.id)&&n.parent===node.parent)
    const anchor=promoted[0]||nodes.find(n=>n.id===entry.nextSibling)
    nodes.splice(anchor?nodes.indexOf(anchor):Math.min(entry.index,nodes.length),0,node)
    for(const n of promoted)n.parent=node.id
    for(const field of ['edgeNotes','edgeStyles']){
      Object.assign(book[field]??={},entry.edges[field])
    }
    const us=bindNodes(d)
    if(unit)us.push(unit)
    d.chosenNodes=us
    if(row){
      const rows=d.paragraphs,at=rows.findIndex(p=>p.id===entry.nextRow)
      const index=at<0?Math.min(entry.rowIndex,rows.length):at
      const tail=rows.find(p=>p.id===entry.tail?.id)
      if(tail&&index===rows.length)tail.after=entry.tail.after
      if(index<rows.length&&!row.after)row.after='\n\n'
      rows.splice(index,0,row)
      for(const p of rows)if(entry.detached.includes(p.id)&&!p.nodeId)p.nodeId=node.id
      d.activeParagraph=row.id
    }
    book.active=node.id;book.reveal=true
    d.frameworkTree=nodes;orderedDraft(d,book,topic)
  }
  function mergePair(d,book,ids){
    if(ids.size!==2)return null
    const rows=d.paragraphs.filter(p=>ids.has(p.nodeId))
    if(rows.length!==2||rows[0].nodeId===rows[1].nodeId)return null
    if(d.paragraphs.indexOf(rows[1])!==d.paragraphs.indexOf(rows[0])+1)return null
    const order=remixCanvas.walk(book).filter(({n})=>!n.src.group)
    const at=order.findIndex(({n})=>n.id===rows[0].nodeId)
    return at>=0&&order[at+1]?.n.id===rows[1].nodeId?rows:null
  }
  function mergeSegments(d,book,ids,topic){
    const pair=mergePair(d,book,ids)
    if(!pair)return false
    const [first,second]=pair,original=structuredClone(first),us=bindNodes(d)
    const parts=pair.flatMap(p=>p.parts||[{angle:p.angle,label:us[p.unit].label,source:source(us[p.unit],topic)}])
    const firstNode=book.nodes.find(n=>n.id===first.nodeId),label=firstNode.label
    book.active=second.nodeId;d.activeParagraph=second.id
    removeFromFrame(d,book,topic)
    const entry=d.deletedSegments.at(-1)
    entry.merge={first:original,label,nodeAngle:firstNode.angle,unit:structuredClone(us[original.unit])}
    first.text=original.text+original.after+second.text;first.after=second.after
    first.parts=parts;first.angle=pair.map(p=>p.angle).filter(Boolean).join('\n');delete first.preview
    firstNode.label=parts.map(part=>part.label).join(' ／ ')
    firstNode.angle=first.angle
    Object.assign(d.chosenNodes.find(u=>u.nodeId===first.nodeId),{label:firstNode.label,angle:first.angle})
    d.activeParagraph=first.id;book.active=first.nodeId;book.reveal=true
    orderedDraft(d,book,topic);return true
  }
  function insertTransitions(d,topic){
    if(!d.frameworkTree?.some(n=>n.pendingTransition))return 0
    const book={...d.frameView,nodes:d.frameworkTree},ordered=remixCanvas.units(book)
    const existing=bindNodes(d),rows=d.paragraphs
    const pending=new Set(book.nodes.filter(n=>n.pendingTransition).map(n=>n.id))
    let count=0
    for(const [i,u] of ordered.entries()){
      if(!pending.has(u.nodeId)||rows.some(p=>p.nodeId===u.nodeId))continue
      const upcoming=new Set(ordered.slice(i+1).map(n=>n.nodeId))
      const at=rows.findIndex(p=>upcoming.has(p.nodeId))
      const node=book.nodes.find(n=>n.id===u.nodeId)
      if(!node.transitionText)continue
      const row=record(node.transitionText,existing.length,u)
      delete node.transitionText
      delete node.pendingTransition
      row.nodeId=u.nodeId
      if(at<0){
        row.after=rows.at(-1)?.after||''
        if(rows.length)rows.at(-1).after='\n\n'
        rows.push(row)
      }else rows.splice(at,0,row)
      existing.push(u);d.activeParagraph=row.id;count++
    }

    d.chosenNodes=existing
    orderedDraft(d,book,topic)
    return count
  }
  function source(u,topic){
    if(!u||u.original||u.kind==='own')return null
    const s=u.source||{},t=topic(s.topicId||u.id)
    const ps=s.ps||[...String(u.sourceTag||'').matchAll(/P(\d+)/g)].map(m=>Number(m[1])-1)
    if(!ps.length&&Number.isInteger(u.i))ps.push(u.i)
    const quotes=s.paragraphs?.length?s.paragraphs:ps.map(i=>({i,text:t?.mapBook?.passages[i]?.text})).filter(p=>p.text)
    return {url:s.url||t?.url,path:s.path,by:s.by||t?.by,title:s.title||t?.title,platform:s.platform||t?.platform,quotes:quotes.length?quotes:[{i:ps.length===1?ps[0]:null,text:s.line||u.line}]}
  }
  function sourceExcerpt(s){
    if(!s)return '<p class="pw-original">来源 · 我的原创</p>'
    return '<small>'+e([s.by,s.platform].filter(Boolean).join(' · '))+'</small><b>《'+e(s.title)+'》</b>'+(s.path?.length?'<small>'+e(s.path.join(' › '))+'</small>':'')+(s.url?'<small>'+e(s.url)+'</small>':'')+s.quotes.map(q=>'<blockquote>'+(q.i!=null?'<small>P'+(q.i+1)+'</small>':'')+e(q.text)+'</blockquote>').join('')
  }
  function mergedSources(parts){
    return '<section class="pw-source pw-merged"><h3>合并前的段落</h3>'+parts.map((part,i)=>
      '<article><h4>'+e((i+1)+' · '+part.label)+'</h4><small>原段切入点</small><p>'+e(part.angle||'未填写')+'</p>'+sourceExcerpt(part.source)+'</article>').join('')+'</section>'
  }
  function render(d){
    const rows=d.paragraphs
    return '<div class="pw-layout"><section class="flow-paper pw-paper"><label for="draft-title">标题</label><input id="draft-title" data-field="title" maxlength="200" value="'+e(d.title)+'"><details class="pw-overall"><summary>整篇切入点与提纲</summary><textarea aria-label="整篇切入点" data-field="angle" rows="2">'+e(d.angle)+'</textarea><pre>'+e(d.outline)+'</pre><button class="btn" id="generate-in-writer" '+(d.angle.trim()?'':'disabled')+'>另生成一版</button></details>'+
      '<header class="pw-heading"><h2>正文</h2><small>'+rows.length+' 段 · 点段落对照出处</small></header><div class="pw-body">'+rows.map((p,i)=>'<div class="pw-row" data-pw-row="'+i+'"><label for="pw-text-'+i+'">'+String(i+1).padStart(2,'0')+'</label><textarea spellcheck="false" aria-label="正文第 '+(i+1)+' 段" id="pw-text-'+i+'" data-pw-text="'+i+'" rows="1">'+e(p.text)+'</textarea></div>').join('')+'</div></section><aside class="flow-panel pw-panel" aria-label="当前段落对照"></aside></div>'
  }
  function attach(d,{topic,persist,openFrame,returnFocus}){
    const host=document.querySelector('.pw-layout'),panel=host.querySelector('.pw-panel'),us=bindNodes(d),rows=d.paragraphs
    if(!rows.length){
      panel.innerHTML='<h2>正文暂无段落</h2><button class="flow-link" data-empty-frame>回框架调整 ↗</button>'
      panel.querySelector('button').onclick=()=>openFrame('document')
      persist();return
    }
    let active=Math.max(0,rows.findIndex(p=>p.id===d.activeParagraph))
    function fit(el){
      if(CSS.supports('field-sizing','content'))return
      el.style.height='0px';el.style.height=(el.scrollHeight+2)+'px'
    }
    function save(){d.activeParagraph=rows[active].id;persist()}
    function candidates(p){
      if(!p.preview)return ''
      return '<div class="pw-preview"><h3>候选稿</h3><p>'+e(p.preview.text)+'</p><div><button class="btn" data-pw-action="cancel">放弃候选稿</button><button class="btn accent" data-pw-action="accept">替换本段</button></div></div>'
    }
    function inspect(){
      const p=rows[active],u=us[p.unit],s=source(u,topic),path=framePath(d,u)
      host.querySelectorAll('.pw-row').forEach((row,i)=>row.classList.toggle('current',i===active))
      const frame=u?'<div class="pw-frame-link"><small>框架节点 '+e(u.number)+'</small><button class="flow-link" data-pw-action="frame">回框架调整 ↗</button></div><p class="pw-trail">'+path.map(e).join(' › ')+'</p>':p.lead?'<p>整篇开场</p>':'<label>关联框架节点<select id="pw-link"><option value="">选择此段对应的节点</option>'+us.map((v,i)=>'<option value="'+i+'">'+e(v.number+' · '+(v.label||idea(v)))+'</option>').join('')+'</select></label>'
      panel.innerHTML='<header class="pw-heading"><h2>段落对照</h2><small>正文第 '+(active+1)+' 段</small></header>'+frame+
        '<label for="pw-angle">本段切入点</label><textarea id="pw-angle" rows="3" placeholder="这一段，你想怎么讲？">'+e(p.angle)+'</textarea>'+
        '<div class="pw-rewrite"><small>'+e(window.productionDraftModel('rewrite'))+' · 单段改写</small><button class="btn accent" data-pw-action="generate" '+(p.angle.trim()?'':'disabled')+'>只重写这一段</button></div><div id="pw-result" aria-live="polite">'+candidates(p)+'</div>'+
        (p.parts?mergedSources(p.parts):u?.joinedParts?.length?mergedSources(u.joinedParts.map(item=>({label:item.label,angle:item.angle,source:source(item,topic)}))):s?'<section class="pw-source"><h3>原始旁白</h3>'+sourceExcerpt(s)+'</section>':u||p.lead?sourceExcerpt(null):'')
      if(u?.citations?.length)panel.insertAdjacentHTML('beforeend','<section class="pw-source"><h3>本段资料引用</h3>'+u.citations.map(c=>'<p><b>'+e(c.source.title)+'</b> · '+e(c.label)+'</p><p>'+e(c.text)+'</p>'+(c.source.line?'<blockquote>'+e(c.source.line)+'</blockquote>':'')).join('')+'</section>')
    }
    function invalidate(p){delete p.preview;panel.querySelector('#pw-result').replaceChildren()}
    function select(i){if(active!==i){active=i;inspect();panel.scrollTop=0;save()}}
    host.querySelectorAll('[data-pw-text]').forEach((el,i)=>{
      el.value=rows[i].text;fit(el)
      el.onfocus=()=>select(i)
      el.oninput=()=>{select(i);const p=rows[i];p.text=el.value;invalidate(p);d.body=join(rows);fit(el);save()}
    })
    host.querySelector('.pw-body').onclick=ev=>{const row=ev.target.closest('.pw-row');if(row)select(Number(row.dataset.pwRow))}
    panel.oninput=ev=>{
      if(ev.target.id!=='pw-angle')return
      const p=rows[active];p.angle=ev.target.value;invalidate(p)
      panel.querySelector('[data-pw-action="generate"]').disabled=!p.angle.trim();save()
    }
    panel.onchange=ev=>{
      if(ev.target.id!=='pw-link'||ev.target.value==='')return
      const p=rows[active];p.unit=Number(ev.target.value);p.nodeId=us[p.unit].nodeId;p.angle=p.angle||idea(us[p.unit]);delete p.preview;inspect();save()
    }
    panel.onclick=ev=>{
      const action=ev.target.closest('[data-pw-action]')?.dataset.pwAction
      if(!action)return
      const p=rows[active],result=panel.querySelector('#pw-result')
      if(action==='frame'&&p.nodeId){save();openFrame(p.nodeId);return}
      if(action==='generate'&&p.angle.trim()){
        const base=p.text,angle=p.angle
        void withProductionButton(ev.target.closest('button'),async()=>{
          const response=await productionAI('rewrite',{title:d.title,base,angle,source:us[p.unit],previous:rows[active-1]?.text,next:rows[active+1]?.text})
          if(p.text!==base||p.angle!==angle||!d.paragraphs.includes(p))return
          p.preview={base,angle,text:response.text,model:response.model};persist()
          if(panel.isConnected && rows[active]===p)inspect()
        })
        return
      }else if(action==='cancel')invalidate(p)
      else if(action==='accept'&&p.preview&&p.preview.base===p.text&&p.preview.angle===p.angle){
        p.text=p.preview.text;delete p.preview;d.body=join(rows)
        const u=us[p.unit]
        if(u){
          let stored=d.chosenNodes.find(n=>n.nodeId&&n.nodeId===u.nodeId)
          if(!stored&&!d.chosenNodes.some(n=>n.kind==='group'))stored=d.chosenNodes[p.unit]
          if(!stored){
            for(const g of d.chosenNodes.filter(n=>n.kind==='group')){
              stored=g.members.find(m=>g.id+'/'+m.nodeId===u.nodeId)
              if(stored)break
            }
          }
          if(stored){stored.angle=p.angle;if(stored.note!=null)stored.note=p.angle}
          const treeNode=d.frameworkTree?.find(n=>n.id===u.nodeId)
          if(treeNode)treeNode.angle=p.angle
          u.angle=p.angle;if(u.note!=null)u.note=p.angle
          d.outline=outline(us,topic);host.querySelector('.pw-overall pre').textContent=d.outline
        }
        const area=host.querySelector('[data-pw-text="'+active+'"]');area.value=p.text;fit(area)
        result.textContent='已替换第 '+(active+1)+' 段'
      }
      save()
    }
    inspect();save()
    if(returnFocus){
      const field=host.querySelector('[data-pw-text="'+active+'"]')
      field.focus({preventScroll:true});field.scrollIntoView({block:'nearest'})
    }
  }
  window.paragraphWriter={bindNodes,orderedDraft,mergePair,mergeSegments,removeFromFrame,undoRemoval,insertTransitions,units,outline,initial,join,ensure,render,attach}
})()
