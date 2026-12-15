const { setTimeout: delay } = require('node:timers/promises')
const { editorExpression } = require('./video-editor-dom.cjs')

function normalizeTopics(values) {
  const list=Array.isArray(values)?values:String(values || '').split(/[\s,#＃，、]+/u)
  return [...new Set(list.flatMap(v=>String(v || '').split(/[,#＃，、]+/u)).map(v=>v.trim()).filter(Boolean))]
}
function bodyTopics(body) {
  return [...String(body || '').matchAll(/[#＃]([^\s#＃,，、。！？；：.!?;:()[\]（）]+)/gu)]
    .filter(m => !/https?:\/\/\S*$/.test(String(body).slice(0,m.index))).map(m=>m[1])
}

// Serialized into the official editor. All reads and selections stay inside one visible caption.
function topicDom(root, platform, action, args = {}) {
  const visible = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' &&
    !n.closest('[hidden],[aria-hidden=true],[role=dialog],dialog')
  const flat = s => String(s || '').replace(/＃/g,'#').replace(/\u200b/g,'').replace(/\s+/g,' ').trim()
  const name = s => String(s || '').trim().replace(/^[#＃]/,'').replace(/\[话题\]#?$/,'').trim()
  const conflict = message => ({conflict:message})
  if (args.time !== undefined && performance.timeOrigin !== args.time) return conflict('投稿页已改变，话题未继续选择')
  const preferred = platform === 'douyin' ? '.editor-kit-container[contenteditable],.zone-container[contenteditable]' : '.tiptap.ProseMirror[contenteditable]'
  let editors = [...root.querySelectorAll(preferred)].filter(visible)
  if (!editors.length) editors = [...root.querySelectorAll('[contenteditable=true],[contenteditable=""],textarea[placeholder*="简介"],textarea[placeholder*="描述"]')].filter(visible)
  if (editors.length !== 1) return {reason:'未找到唯一话题编辑器',picked:[]}
  const editor = editors[0]
  const selector = platform === 'douyin' ? '[data-mention]' : 'a.tiptap-topic,[data-type=topic],[data-topic-id]'
  const tokens = [...editor.querySelectorAll(selector)].filter(n => visible(n) && (platform === 'xhs' || /^[#＃]/.test(n.innerText || n.textContent || '')))
  const picked = tokens.map(n=>name(n.innerText || n.textContent))
  let caption = editor.value ?? editor.innerText
  for(const n of tokens) caption = caption.split(n.innerText || n.textContent).join('#'+name(n.innerText || n.textContent))
  const state = {picked,duplicates:picked.filter((v,i)=>picked.indexOf(v)!==i),time:performance.timeOrigin,rich:editor.isContentEditable}
  if (args.expected !== undefined && flat(caption) !== flat(args.expected)) return conflict('正文已有其他内容，话题未继续选择，请在平台核对')
  if (action === 'inspect') return state
  if (!editor.isContentEditable) return {...state,reason:'当前为纯文本编辑器，话题保留为文字'}
  const doc = editor.ownerDocument, selection = doc.getSelection()
  if(['guard','candidate'].includes(action) && doc.activeElement!==editor && !editor.contains(doc.activeElement))
    return conflict('焦点已离开正文，话题选择已停止')
  if (action === 'guard') {
    if (editor.textContent !== args.raw || !selection || selection.rangeCount !== 1) return conflict('正文或光标已改变，话题选择已停止')
    const range = selection.getRangeAt(0)
    if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return conflict('光标已离开正文，话题选择已停止')
    const before = doc.createRange(); before.selectNodeContents(editor); before.setEnd(range.startContainer,range.startOffset)
    return before.toString() === args.prefix && selection.toString() === args.selected ? {safe:true} : conflict('光标已改变，话题选择已停止')
  }
  if (action === 'prepare') {
    if (picked.includes(args.topic)) return {...state,already:true}
    const walker = doc.createTreeWalker(editor,NodeFilter.SHOW_TEXT)
    let node
    while((node=walker.nextNode())) {
      if (node.parentElement.closest(selector) || node.parentElement.closest('[contenteditable=false]')) continue
      for(const prefix of ['#','＃']) {
        const token = prefix+args.topic
        for(let at=node.data.indexOf(token);at>=0;at=node.data.indexOf(token,at+1)) {
          const next=node.data[at+token.length]
          if(next && !/[\s#＃,，、。！？；：.!?;:()[\]（）]/u.test(next)) continue
          const range=doc.createRange();range.setStart(node,at);range.setEnd(node,at+token.length)
          const before=doc.createRange();before.selectNodeContents(editor);before.setEnd(node,at)
          const after=doc.createRange();after.selectNodeContents(editor);after.setStart(node,at+token.length)
          editor.focus();selection.removeAllRanges();selection.addRange(range)
          return {...state,raw:editor.textContent,prefix:before.toString(),suffix:after.toString(),selected:token}
        }
      }
    }
    return {...state,reason:'未找到可安全转换的原话题文字'}
  }
  if(action === 'candidate') {
    const suggestions = platform === 'douyin' ? '[class*="mention-suggest"] [class*="tag-hash"]' :
      '[class*="topic"] .item,[class*="suggest"] .item,[role=listbox] [role=option]'
    const matches=[...root.querySelectorAll(suggestions)].filter(n=>visible(n) && !editor.contains(n) &&
      name((n.innerText || n.textContent || '').split('\n')[0])===args.topic)
    if(matches.length!==1) return {...state,ambiguous:matches.length>1}
    const n=matches[0];n.scrollIntoView({block:'nearest'})
    const r=n.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2
    const top=doc.elementFromPoint(x,y)
    return {...state,point:top && (top===n || n.contains(top)) ? {x,y} : null}
  }
  return state
}

async function selectTopics({wc,platform,href,expected,tags=[],pending=()=>true,documentTime,readOnly=false,timeoutMs=4000,runScript,runCommand}) {
  const requested=normalizeTopics([...bodyTopics(expected).filter(t=>!tags.some(full=>String(full).startsWith(t+' '))),...tags])
  if(!['douyin','xhs'].includes(platform) || !requested.length) return {requested:[],picked:[],missing:[],duplicates:[]}
  const evaluate = async (action,args={}) => {
    if(!pending() || wc.getURL()!==href) throw Error('任务或投稿页已改变，话题选择已停止')
    const script=editorExpression(platform,href,topicDom,platform,action,{expected,time:documentTime,...args})
    const value=await (runScript ? runScript(script) : wc.executeJavaScript(script,true))
    if(!value || value.conflict) throw Error(value?.conflict || '投稿页已改变，话题选择已停止')
    return value
  }
  let state=await evaluate('inspect'),reason=state.reason || (!state.rich?'当前为纯文本编辑器，话题保留为文字':'')
  documentTime ??= state.time
  const finish = s => ({requested,picked:requested.filter(t=>s.picked?.includes(t)),missing:requested.filter(t=>!s.picked?.includes(t)),duplicates:s.duplicates || [],reason})
  if(readOnly || !state.rich || requested.every(t=>state.picked.includes(t))) return finish(state)
  const dbg=wc.debugger,owns=!dbg.isAttached()
  const command=(name,args)=>runCommand?runCommand(name,args):dbg.sendCommand(name,args)
  if(owns) dbg.attach('1.3')
  try {
    for(const topic of requested.slice(0,platform==='douyin'?5:10)) {
      state=await evaluate('prepare',{topic})
      if(state.already) continue
      if(state.raw===undefined) {reason=state.reason;continue}
      const guard=await evaluate('guard',{expected:undefined,raw:state.raw,prefix:state.prefix,selected:state.selected})
      if(!guard.safe) throw Error('正文或光标已改变，话题选择已停止')
      // Replace only the same existing token, atomically; interruption cannot truncate its name.
      await command('Input.insertText',{text:'#'+topic})
      const until=Date.now()+timeoutMs
      let clicked=false
      while(Date.now()<until) {
        const candidate=await evaluate('candidate',{topic})
        if(candidate.picked?.includes(topic)) {clicked=true;break}
        if(candidate.point) {
          for(const type of ['mousePressed','mouseReleased']) {
            if(!pending() || wc.getURL()!==href) throw Error('任务或投稿页已改变')
            await command('Input.dispatchMouseEvent',{type,...candidate.point,button:'left',clickCount:1})
          }
          clicked=true;break
        }
        await delay(150)
      }
      // A click is not success: wait for a real topic node in this caption.
      const settle=Date.now()+1200
      do {
        state=await evaluate('inspect')
        if(state.picked.includes(topic) || !clicked) break
        await delay(100)
      } while(Date.now()<settle)
      if(!state.picked.includes(topic)) reason='未取得唯一同名联想或平台话题节点，保留原文字'
    }
    return finish(await evaluate('inspect'))
  } finally {if(owns && dbg.isAttached()) dbg.detach()}
}
module.exports={normalizeTopics,bodyTopics,topicDom,selectTopics}
