const path = require('node:path')
const {randomUUID} = require('node:crypto')
const {editorExpression} = require('./video-editor-dom.cjs')

// Runs inside the official new-post editor. All confirmation clicks are scoped
// to a recognized cover dialog that this handoff has supplied with an image.
function coverDom(root, platform, action, key, state) {
  const visible = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden'
  const all = (scope, css) => [...scope.querySelectorAll(css)]
  const unique = nodes => nodes.length === 1 ? nodes[0] : null
  const leaf = nodes => unique(nodes.filter(n => !nodes.some(child => n !== child && n.contains(child))))
  const words = n => (n.innerText || '').trim()
  const controls = (scope, re) => leaf(all(scope,'button,[role=button],[role=tab],a,span,div')
    .filter(n => visible(n) && !n.disabled && n.getAttribute('aria-disabled') !== 'true' &&
      !(n.form && n.type === 'submit') && !n.closest('label') && !n.querySelector('input[type=file]') && re.test(words(n))))
  function activate(node, result) {
    if (platform !== 'douyin') { node.click(); return result }
    // Some Douyin cover controls require trusted pointer events. Check the
    // visible hit target before dispatch, including a possible tutorial overlay.
    node.scrollIntoView({block:'center',inline:'nearest'})
    const box = node.getBoundingClientRect(), x = box.x + box.width / 2, y = box.y + box.height / 2
    const hit = root.elementFromPoint(x,y)
    if (!hit || !node.contains(hit) || hit.closest('button[type=submit],input[type=submit]')) return null
    return {point:{x,y}, result}
  }
  const dialogs = all(root,'[role=dialog],dialog[open],.ant-modal,.weui-desktop-dialog,.dy-creator-content-modal,.d-modal,.bcc-dialog,.bcc-modal')
    .filter(n => visible(n) && /封面|cover|个人主页卡片|分享卡片/i.test([n.getAttribute('aria-label'),words(n)].join(' ')))
  const crop = dialogs.find(n => /^(裁剪封面图|裁剪封面|Crop cover)$/i.test(
    n.querySelector('h2,h3,[role=heading],.weui-desktop-dialog__title')?.textContent.trim() || words(n).split('\n')[0]))
  const dialog = crop || leaf(dialogs)
  const slotSelector = key === 'wide' ? '.horizon-cover-wrap,.horizontal-cover-wrap,.wide-cover,.cover-wide' : '.vertical-cover-wrap,.portrait-cover,.cover-portrait'
  const entry = leaf(all(root,slotSelector).filter(visible))
  const tabs = dialog ? all(dialog,'button,[role=tab],span,div').filter(n => visible(n) && /^设置[横竖]封面$/.test(words(n))) : []
  const generic = platform === 'instagram' ? '[data-fatio-reel-cover]' : platform === 'youtube' ? 'ytcp-video-thumbnail-editor' : platform === 'bilibili' ? '.cover-module-main,.cover-preview' :
    platform === 'xhs' ? '.upload-cover,.cover-plugin-preview .default.pointer,.cover .default,.cover-preview' :
    platform === 'tiktok' ? '[data-e2e*=cover],.cover-preview,.cover-container' : '.cover-preview,.cover-setting'
  const candidates = all(root,generic).filter(visible)
  const previewScope = leaf(candidates.filter(n=>n.matches('img') || n.querySelector('img') || getComputedStyle(n).backgroundImage!=='none')) || leaf(candidates)
  const marked = state.scopeId && root.querySelector('[data-fatio-cover="'+state.scopeId+'"]')
  const scope = marked || entry || (state.generic ? previewScope : null)
  const previewOf = target => {
    if(!target || !visible(target)) return ''
    const images=[...(target.matches?.('img')?[target]:[]),...all(target,'img')]
      .filter(i=>visible(i) && i.complete && i.naturalWidth>0).map(i=>i.currentSrc || i.src)
    const backgrounds=[target,...all(target,'[style]')].filter(visible).map(n=>{
      const value=getComputedStyle(n).backgroundImage
      const url=/^url\(["']?(.*?)["']?\)$/.exec(value)?.[1]
      if(!url) return ''
      if(n.__fatioCoverBackground?.value!==value){
        const img=new Image();img.src=url;n.__fatioCoverBackground={value,img}
      }
      const img=n.__fatioCoverBackground.img
      return img.complete && img.naturalWidth>0 ? value : ''
    })
    return [...images,...backgrounds].filter(Boolean).sort().join('|')
  }
  const mark = target => { if(target && target!==root && target!==dialog && state.scopeId) target.setAttribute('data-fatio-cover',state.scopeId) }
  const preview = previewOf(scope)
  const selected = n => {
    for(const attr of ['aria-selected','aria-checked']) if(n.hasAttribute(attr)) return n.getAttribute(attr)==='true'
    const cls=String(n.className)
    return !/unselected|unchecked|inactive|not[-_](?:active|selected|checked)/i.test(cls) && /(?:^|[-_\s])(active|selected|checked)(?:$|[-_\s])/.test(cls)
  }
  const active = tabs.filter(selected)
  const selectedSlot = active.length===1 ? (/横/.test(words(active[0]))?'wide':'portrait') : null
  const ratio = dialog && platform==='xhs' ? controls(dialog,/^3\s*[:：/]\s*4$/) : null
  const ratioSelected = ratio && selected(ratio)
  if (action === 'status') {
    if (dialogs.length && !dialog) return '等待封面弹窗'
    if (dialog) {
      if(state.readOnly) return {waiting:'封面弹窗仍未关闭'}
      const owned=root.querySelector('[data-fatio-cover-dialog="'+state.scopeId+'"]')
      if(dialog!==owned && !(crop && owned && visible(owned))) return {conflict:'封面弹窗已改变，请核对当前图片'}
      if(tabs.length && selectedSlot && selectedSlot!==key) return {conflict:'封面横竖槽位已改变，请在平台核对'}
      if(ratio && !ratioSelected) return {conflict:'平台未保持3:4封面裁剪比例，请核对'}
      if (all(dialog,'.uploading-status,.uploading-wrap,[aria-busy=true]').some(visible)) return '等待平台处理封面'
      const confirm = controls(dialog,/^(确定|确认|完成|保存|应用|Done|Save|Confirm)$/i)
      if (confirm && !confirm.closest('[class*="button-disabled"],[aria-disabled=true],button:disabled') && Date.now() - (state.lastClick || 0) > 1500) {
        return activate(confirm,crop ? '正在确认封面裁剪' : '正在确认封面')
      }
      return '等待平台处理封面'
    }
    const selected=scope && all(scope,'input[type=file]').find(n=>n.files.length)
    if(selected && selected.files[0].name!==state.filename) return {conflict:'封面已被更换，请在平台核对'}
    return preview && preview!==state.preview ? {preview} : {waiting:'已选入封面，尚未读到新的平台预览'}
  }
  const markedScope = dialog || root
  const inputs = all(markedScope,'input[type=file]').filter(n => {
    const container = n.closest('[role=dialog],dialog,.ant-modal,.weui-desktop-dialog,.dy-creator-content-modal,.d-modal,.bcc-dialog,.bcc-modal')
    if (container && !visible(container)) return false
    if (n.disabled || /video|mp4/i.test(n.accept)) return false
    if (!/image|jpe?g|png|webp/i.test(n.accept) && !(dialog && n.closest('.single-cover-uploader-wrap'))) return false
    if (n.closest('[hidden],[aria-hidden=true]')) return false
    // A reference-image uploader is a different operation in Douyin's cover dialog.
    if (n.closest('.semi-upload') && !n.closest('.semi-upload')?.querySelector('.semi-upload-drag-area-main-text')) return false
    if (/replace/i.test(n.className) || n.closest('[class*=reference]')) return false
    return true
  })
  const matches = []
  for (const n of inputs) {
    let labels = [n.name,n.id,n.getAttribute('aria-label'),n.title,...Array.from(n.labels || [],l => l.innerText)]
    for (let e=n.parentElement, i=0; e && e!==root && e!==dialog && e.tagName!=='BODY' && i<4; i++,e=e.parentElement) {
      if (e.querySelectorAll('input[type=file]').length !== 1) break
      labels.push(e.className,e.innerText?.length < 90 ? e.innerText : '')
    }
    if (dialog) labels.push(dialog.getAttribute('aria-label'),dialog.querySelector('h2,h3,.weui-desktop-dialog__title')?.innerText)
    if (dialog && inputs.length === 1) labels.push('cover')
    const label = labels.join(' ')
    if (!/thumbnail|cover|poster|封面|缩略图|个人主页卡片|分享卡片/i.test(label)) continue
    const wide = /横|宽屏|landscape|horizontal|wide|分享卡片|(?:16\s*[:：/]\s*(9|10)|4\s*[:：/]\s*3)/i.test(label)
    const portrait = /竖|纵|portrait|vertical|个人主页卡片|[39]\s*[:：/]\s*(?:4|16)/i.test(label)
    if (wide && portrait) continue
    const direction = wide ? 'wide' : portrait ? 'portrait' : null
    const scoped = dialog && state.opened && (entry || tabs.length)
    if (direction ? direction !== key : !scoped && !state.generic) continue
    matches.push({n,generic:!direction && !scoped,direction})
  }
  const match = matches.length === 1 ? matches[0] : null
  if (action === 'input') return match && (!tabs.length || match.direction || selectedSlot===key) && (!ratio || ratioSelected) ? match.n : null
  if (tabs.length && !state.tab) {
    const tab = controls(dialog,key === 'wide' ? /^设置横封面$/ : /^设置竖封面$/)
    if (tab) return activate(tab,{tab:true,opened:true})
  }
  if(tabs.length && match && !match.direction && selectedSlot!==key) return {slotUnconfirmed:true}
  if(ratio && !ratioSelected) {
    if(!state.ratio) return activate(ratio,{ratio:true})
    return {ratioUnconfirmed:true}
  }
  if (match) {
    if(dialog && state.scopeId) dialog.setAttribute('data-fatio-cover-dialog',state.scopeId)
    const local=!dialog && match.n.closest('label,[class*=cover],[class*=poster]')
    const target=scope || local
    if(local && all(local,'input[type=file]').length===1) mark(local)
    else mark(scope)
    return {input:true,generic:match.generic,dialog:!!dialog,preview:previewOf(target)}
  }
  if (dialog) {
    if (!state.local) {
      const local = controls(dialog,/^(上传封面|本地上传|自定义封面|上传图片|Upload cover|Upload photo)$/i)
      if (local) return activate(local,{local:true})
    }
    return {}
  }
  if (state.opened && platform === 'channels') {
    const edit = unique(all(root,'.img-recommend-wrap .btn-directly-edit').filter(visible))
    if (edit && words(edit) === '直接编辑') { edit.click(); return {} }
  }
  if (state.opened) return {}
  if (entry?.querySelector('.loading-wrap')) return {}
  let button = entry
  if (!button && platform === 'channels' && key === 'wide' && all(root,'.vertical-cover-wrap').some(visible)) return {unsupported:true}
  if (!button && platform === 'kuaishou') {
    const label = unique(all(root,'span').filter(n => visible(n) && words(n) === '封面设置'))
    button = label?.parentElement?.nextElementSibling?.querySelector('div') || null
  }
  if (!button && platform === 'xhs') button = unique(all(root,'.upload-cover,.cover-plugin-preview .default.pointer').filter(visible))
  if (!button && platform === 'bilibili') button=leaf(all(root,'.cover-module-main .cover-empty,.cover-module-main .cover-preview').filter(visible))
  if (!button) button = controls(root,/^(设置封面|编辑封面|选择封面|修改封面|编辑视频封面|更换封面|Edit cover)$/i)
  if (!button && platform === 'douyin') button = leaf(all(root,'[class*="cover-"]').filter(n =>
    visible(n) && n.querySelector('img') && !n.closest('label,button[type=submit]') && getComputedStyle(n).cursor === 'pointer'))
  if (button) { mark(scope || button.closest('[class*=cover],[class*=poster]'));return activate(button,{opened:true}) }
  return {}
}

async function advanceCover(wc, href, platform, key, file, state, options = {}) {
  if(options.valid && !options.valid()) throw Error('任务或页面已改变，封面未继续上传')
  state.scopeId ||= randomUUID()
  state.filename ||= path.basename(file)
  state.documentTime ??= options.documentTime ?? await wc.executeJavaScript('performance.timeOrigin')
  state.readOnly=!!options.readOnly
  const evaluate=script=>options.runScript?options.runScript(script):wc.executeJavaScript(script,true)
  const command=(method,args)=>options.runCommand?options.runCommand(method,args):wc.debugger.sendCommand(method,args)
  const expression = action => 'performance.timeOrigin === '+JSON.stringify(state.documentTime)+' ? ('+
    editorExpression(platform, href, coverDom, platform, action, key, state)+') : null'
  const interact = async action => {
    const step = await evaluate(expression(action))
    if(step===null) throw Error('投稿页已改变，请核对封面；不会自动重选')
    if (!step?.point || wc.getURL() !== href) return step?.point ? null : step
    const dbg = wc.debugger, owns = !dbg.isAttached()
    if (owns) dbg.attach('1.3')
    try {
      for (const type of ['mousePressed','mouseReleased']) {
        if (wc.getURL() !== href) return null
        if(options.valid && !options.valid()) throw Error('任务状态已改变')
        await command('Input.dispatchMouseEvent',{type,...step.point,button:'left',clickCount:1})
      }
      return step.result
    } finally { if (owns && dbg.isAttached()) dbg.detach() }
  }
  if (state.sent || options.readOnly) {
    const status = await interact('status')
    if (typeof status==='string' && status.startsWith('正在确认封面')) state.lastClick = Date.now()
    if (status === '正在确认封面') state.confirmed = true
    if(status?.conflict) {state.done=false;state.unverified=true;throw Error(status.conflict)}
    if(status?.preview) {
      if(state.done && status.preview!==state.confirmedPreview) {
        state.done=false;state.unverified=true;throw Error('封面预览已改变，请核对当前图片')
      }
      if(state.observedPreview===status.preview && Date.now()-(state.observedAt || 0)>=250) {
        state.done=true;state.confirmedPreview=status.preview
        return 'done'
      }
      if(state.observedPreview!==status.preview) {state.observedPreview=status.preview;state.observedAt=Date.now()}
    } else if(state.done) {state.done=false;state.unverified=true;throw Error('封面预览无法再次确认，请在平台核对')}
    return typeof status==='string'?status:status?.waiting || '等待平台封面预览稳定'
  }
  const step = await interact('prepare')
  if (!step || wc.getURL() !== href) return
  if (step.unsupported) throw Error('当前页面未识别横版封面槽位，请在平台核对')
  for (const flag of ['opened','tab','local','ratio']) if (step[flag]) state[flag] = true
  if(step.slotUnconfirmed || step.ratioUnconfirmed) throw Error('平台未确认封面槽位或裁剪比例，请在后台核对')
  if (!step.input) return
  const dbg = wc.debugger, owns = !dbg.isAttached()
  if (owns) dbg.attach('1.3')
  let objectId
  try {
    objectId = (await command('Runtime.evaluate',{expression:expression('input')})).result.objectId
    if (!objectId || wc.getURL() !== href) return
    const names = async () => (await command('Runtime.callFunctionOn',{objectId,
      functionDeclaration:'function(){return this.isConnected ? Array.from(this.files, f=>f.name) : null}',returnByValue:true})).result.value
    const before = await names()
    if (!before) return
    if (before.length && (!state.recheck || before[0] !== path.basename(file))) throw Error('封面栏已有人选入图片，请在平台核对')
    if (wc.getURL() !== href) return
    state.sent = true
    state.single = step.generic && state.allowSingle!==false
    state.preview = step.preview
    if (!before.length) await command('DOM.setFileInputFiles',{objectId,files:[file]})
    const after = await names()
    if(after && after.length && after[0]!==state.filename) {state.unverified=true;throw Error('封面文件与目标图片不符')}
    return '封面已选入，等待平台回显'
  } finally {
    if (objectId) await dbg.sendCommand('Runtime.releaseObject',{objectId}).catch(()=>{})
    if (owns && dbg.isAttached()) dbg.detach()
  }
}
module.exports = { advanceCover, coverDom }
