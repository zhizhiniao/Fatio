const fs = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { platforms } = require('./catalog.cjs')
const { attachMedia } = require('./videos.cjs')
const { advanceCover } = require('./video-cover-editor.cjs')
const { editorExpression } = require('./video-editor-dom.cjs')
const { uploadStatus, UploadWait } = require('./video-upload.cjs')
const { selectTopics, normalizeTopics } = require('./video-topics.cjs')
const {advanceSchedule}=require('./video-schedule.cjs')

function withTopics(body, tags) {
  const used = new Set(Array.from(body.matchAll(/[#＃]([^\s#＃,，、]+)/gu), m => m[1]))
  const suffix = tags.filter(t => !used.has(t)).map(t => '#' + t).join(' ')
  return [body, suffix].filter(Boolean).join('\n')
}
function draftCopy(job) {
  return [job.title, withTopics(job.body, JSON.parse(job.videoTags || '[]'))].filter(Boolean).join('\n')
}
async function videoMaterials(store, job, root) {
  if (!job.videoId) throw Error('请选择视频任务')
  const folder = path.join(root, job.id, job.fingerprint?.slice(0,16) || '')
  await fs.mkdir(folder, {recursive: true})
  const formats = JSON.parse(job.coverFormats || '{}')
  if (!Object.keys(formats).length && job.coverId) formats.single = job.coverId
  const files = {}
  for (const [kind, id] of Object.entries(formats)) {
    const image = store.asset(id, true)
    if (!image) throw Error('封面素材缺失')
    const ext = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp'}[image.mime]
    files[kind] = path.join(folder, {wide: '横版封面', portrait: '竖版封面', single: '视频封面'}[kind] + ext)
    await fs.writeFile(files[kind], image.bytes)
  }
  await fs.writeFile(path.join(folder, '投稿文案.txt'), draftCopy(job))
  return { folder, files }
}
function videoRoute(platform, raw, afterUpload) {
  if(platform==='instagram')return require('./instagram-editor.cjs').reelRoute(raw,afterUpload)
  if (!URL.canParse(raw || '')) return false
  const u = new URL(raw), base = new URL(platforms[platform].video)
  if (u.origin !== base.origin || [...u.searchParams.keys()].some(k =>
    /^(aid|bvid|cvid|id|item_?id|note_?id|draft_?id|workId|publishId|edit)$/i.test(k))) return false
  const p = u.pathname.replace(/\/$/, '')
  if (platform === 'youtube') return /^\/channel\/UC[\w-]{22}\/videos\/upload$/.test(p) && (afterUpload || u.searchParams.get('d') === 'ud')
  if (platform === 'douyin' && afterUpload && isDouyinDetails(p)) return true
  return p === base.pathname && [...base.searchParams].every(([k,v]) => u.searchParams.get(k) === v) &&
    !(platform === 'douyin' && u.searchParams.get('default-tab') === '3')
}
function isDouyinDetails(pathname) {
  return /^\/creator-micro\/content\/(publish|post-video|post\/video)\/?$/.test(pathname)
}

// Executed in an identity-verified new video editor. Never submit the surrounding form.
function videoFields(root, platform, copy, writing, verifying = false) {
  const visible = n => !n.disabled && !n.readOnly && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden'
  const all = s => [...root.querySelectorAll(s)].filter(visible)
  const normalize = s => String(s || '').replace(/＃/g,'#').replace(/\s+/g,' ').trim()
  const richTopics = n => ['douyin','xhs'].includes(platform) && n.isContentEditable
  const read = n => {
    let value=(n.value ?? n.innerText ?? '').replace(/\u200b/g, '').replace(/\r\n/g, '\n').trim()
    if(richTopics(n)) {
      for(const t of n.querySelectorAll('[data-mention],a.tiptap-topic,[data-type=topic],[data-topic-id]')) {
        const label=t.innerText || t.textContent
        if(label && /^[#＃]/.test(label)) value=value.split(label).join(label.replace(/\[话题\]#?$/,''))
      }
      return normalize(value)
    }
    return value
  }
  const title = platform === 'youtube' ? all('#title-textarea #textbox[contenteditable=true]') : all('input[placeholder*="标题"],textarea[placeholder*="标题"],input[placeholder*="概括视频"]')
  const caption = platform === 'youtube' ? all('#description-textarea #textbox[contenteditable=true]') : platform === 'tiktok'
    ? all('[data-e2e*="caption"] [contenteditable=true], [contenteditable=true][data-e2e*="caption"], .public-DraftEditor-content[contenteditable=true],textarea[placeholder*="caption" i]')
    : all('textarea[placeholder*="简介"],textarea[placeholder*="描述"],[contenteditable=true],[contenteditable=""]').filter(n => !title.includes(n))
  const combined = platform === 'tiktok' || (platform === 'kuaishou' && !title.length)
  const tagInput = all('input[placeholder*="标签"],input[placeholder*="按回车"],input[aria-label="标签"],input[aria-label="Tags"]')
  const structuredTags = ['bilibili','youtube'].includes(platform) || tagInput.length === 1
  const bodyText = structuredTags ? copy.rawBody : copy.body
  const fields = [
    ...(!combined && copy.title ? [[title, copy.title, '标题']] : []),
    [caption, combined ? [copy.title, bodyText].filter(Boolean).join('\n') : bodyText, '简介']
  ].filter(([,value]) => value)
  const fileNodes = [...root.querySelectorAll(platform === 'bilibili'
    ? '.bcc-upload-wrapper input[type=file]' : platform === 'youtube' ? 'input[type=file][name=Filedata]' : 'input[type=file]')].filter(n => !n.disabled && (platform === 'youtube' && n.name === 'Filedata' || /video|mp4|mov|webm/i.test(n.accept)))
  if (!writing) return {
    documentTime: performance.timeOrigin,
    emptyUpload: fileNodes.length === 1 && !fileNodes[0].files.length,
    occupied: [...title, ...caption, ...tagInput].some(n => read(n) || n.querySelector('img:not(.ProseMirror-separator),video,a')) ||
      fileNodes.some(n => n.files.length) || all('video[src]:not([src=""])').length > 0
  }
  if (fileNodes.some(n => n.files.length && n.files[0].name !== copy.filename))
    return { conflict: '视频已在平台更换，请核对当前稿件' }
  const failure = all('[role=alert],.ant-message-error,[class*="upload-error"]').map(read)
    .find(s => /失败|不支持|超出|超限|上传错误|upload failed/i.test(s))
  if (failure) return { conflict: failure.slice(0,120) }
  const pending = []
  for (const [nodes, value, label] of fields) {
    if (nodes.length !== 1) { pending.push(label); continue }
    const n = nodes[0], before = read(n), expected = richTopics(n)?normalize(value):value.trim()
    if (before === expected) continue
    // Some uploaders initialize the title from our content-addressed filename.
    const filenameTitle = label === '标题' && copy.filename && (before === copy.filename ||
      (/^[0-9a-f]{8,64}(?:…|\.\.\.)?$/i.test(before) && copy.filename.startsWith(before.replace(/…|\.\.\.$/,''))))
    if ((before && !filenameTitle) || n.querySelector('img:not(.ProseMirror-separator),video,a')) {
      pending.push(label + '已有其他内容，请在后台核对')
      continue
    }
    if (!verifying) {
      n.focus()
      if (n.isContentEditable) n.ownerDocument.execCommand('insertText', false, value)
      else {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(n),'value').set.call(n, value)
        n.dispatchEvent(new Event('input',{bubbles:true}))
        n.dispatchEvent(new Event('change',{bubbles:true}))
      }
    }
    if (read(n) !== expected) pending.push(label)
  }
  if (structuredTags && copy.tags.length) {
    if (platform === 'youtube' && !tagInput.length && !verifying) {
      const more = all('#toggle-button').filter(n => /^(显示更多|展开|Show more)$/i.test((n.innerText || n.textContent || '').trim()))
      if (more.length === 1) more[0].click()
    }
    const input = tagInput.length === 1 ? tagInput[0] : null
    const parent = input?.closest('.tag-container,[class*="tag-wrapper"],[class*="tag-list"],[class*="tag-input"]')?.parentElement || input?.parentElement?.parentElement
    const chips = () => new Set(parent ? [...parent.querySelectorAll('[class*="tag-item"],[class*="tag-chip"],.bcc-tag,[role=listitem],ytcp-free-text-chip')].map(n => read(n).replace(/^#/, '')) : [])
    for (const tag of copy.tags) {
      if (chips().has(tag)) continue
      if (!input || verifying || read(input)) { pending.push('平台标签'); break }
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input, tag)
      input.dispatchEvent(new Event('input',{bubbles:true}))
      for (const type of ['keydown','keyup']) input.dispatchEvent(new KeyboardEvent(type,{key:'Enter', code:'Enter', keyCode:13, bubbles:true, cancelable:true}))
      if (!chips().has(tag)) { pending.push('平台标签'); break }
    }
  }
  return { pending, inlineTopics: copy.tags.length > 0 && !structuredTags }
}

function createVideoHandoff(options) {
  if(options.account.platform==='instagram')return require('./instagram-handoff.cjs').createReelsHandoff(options)
  const {win, account, job, verify, video, materials, pending, arm, report,
    checkpoint = () => ({}), saveCheckpoint = () => {}, waitOptions = {}}=options
  const wc = win.webContents, platform = account.platform
  let busy = false, sent = false, paused = false, blocked = !!checkpoint().attempted
  let videoFile, coverFiles, documentTime, uploadURL, seenUpload = false
  const states = new Map()
  const scheduleState={}, schedule=job.platformSchedule?JSON.parse(job.platformSchedule):null
  const tags = normalizeTopics(JSON.parse(job.videoTags || '[]'))
  const copy = {title: job.title, rawBody: job.body, body: withTopics(job.body, tags), tags}
  const outstanding = new Set()
  const bounded = async promise => {
    outstanding.add(promise)
    promise.then(() => outstanding.delete(promise),() => outstanding.delete(promise))
    let timer
    try { return await Promise.race([promise,new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('平台页面长时间未响应，已暂停；请先核对当前页面再继续')),15000)
    })]) } finally { clearTimeout(timer) }
  }
  const run = async () => {
    if (busy || win.isDestroyed()) return
    if (outstanding.size) {
      report('partial','平台上一次请求尚未结束，请先等待或关闭页面核对；不会重新上传',{stage:'recovery'})
      return
    }
    if (blocked) {
      report('partial','上次已选入视频或选入结果未知，请先核对平台；确认需要重传后使用“核对后重新选入”',{stage:'recovery'})
      return
    }
    busy = true
    paused = false
    let last = '等待新建视频页', identityUrl = '', identityAt = 0, user
    let wait = new UploadWait(0, waitOptions)
    let topics = null
    report('working', sent ? '正在检查未完成项' : '正在检查平台编辑器')
    const execute = (href, writing, verifying = false) => {
      const expression = editorExpression(platform,href,videoFields,platform,copy,writing,verifying)
      return bounded(wc.executeJavaScript(writing && documentTime !== undefined ?
        'performance.timeOrigin === ' + JSON.stringify(documentTime) + ' ? (' + expression + ') : null' : expression,true))
    }
    for (const state of states.values()) {
      if (state.unverified) { state.unverified = false; state.recheck = true }
      if (!state.sent) { state.opened = false; state.tab = false; state.local = false }
    }
    try {
      while (!win.isDestroyed()) {
        if (!pending()) throw Error('任务状态已改变')
        if (paused) { report('partial','已暂停等待，保留已选入的视频；可继续未完成项',{stage:'paused'}); return }
        const href = wc.getURL()
        if (!videoRoute(platform,href,sent)) {
          last = '请登录目标账号并进入新建视频页'
          report('working',last)
          if (wait.observe('checking',null)) throw Error(last + '，等待已暂停；登录后可继续')
          await delay(650); continue
        }
        if (href !== identityUrl || Date.now() - identityAt > 30000) {
          report('working','正在核对账号')
          user = await verify()
          if (wc.getURL() !== href) continue
          identityUrl = href
          identityAt = Date.now()
        }
        if (!sent) {
          const state = await execute(href,false)
          if (!state) continue
          if (state.occupied) throw Error('后台已有稿件或素材，请先核对')
          if (!state.emptyUpload) {
            last = '等待视频上传框'; report('working',last)
            if (wait.observe('checking',null)) throw Error(last + '，等待已暂停')
            await delay(650); continue
          }
          videoFile ||= await video()
          copy.filename = path.basename(videoFile)
          user = await verify()
          if (!pending() || wc.getURL() !== href) continue
          // Commit the attempt BEFORE dispatching: an interrupted reply must not cause a second upload.
          saveCheckpoint({attempted:true,videoId:job.videoId,selectedAt:Date.now()})
          sent = true
          documentTime = state.documentTime
          uploadURL = href
          blocked = true
          await bounded(attachMedia(win,account,job,[videoFile]))
          blocked = false
          wait = new UploadWait((await fs.stat(videoFile)).size, waitOptions)
          if (user && platform === 'douyin') await arm(user.uid)
          report('working','视频已选入，等待平台文案栏',{stage:'selected'})
          await delay(400); continue
        }
        if (!pending() || wc.getURL() !== href) continue
        const currentDocument = await bounded(wc.executeJavaScript('performance.timeOrigin'))
        if (currentDocument !== documentTime) {
          const next = new URL(href)
          if (platform !== 'douyin' || !uploadURL || next.pathname === new URL(uploadURL).pathname ||
              !isDouyinDetails(next.pathname))
            { blocked = true; throw Error('投稿页已重新加载，请核对当前视频；不会自动重新上传') }
          documentTime = currentDocument
          uploadURL = null
        }
        const text = await execute(href,true)
        if (!text) continue
        if (text.conflict) throw Error(text.conflict)
        if(text.pending.some(p=>p.includes('已有其他内容'))) throw Error(text.pending.join('、'))
        last = text.pending.length ? '待核对：' + text.pending.join('、') : '文案已填入'
        const upload = await bounded(wc.executeJavaScript(editorExpression(platform,href,uploadStatus),true))
        if (!upload || wc.getURL() !== href) continue
        if (upload.stage === 'error') throw Error(upload.error)
        if (platform === 'youtube' && upload.stage === 'unknown') {
          report('working','等待 YouTube 明确回显上传或处理状态；请保留投稿对话框',{stage:'uploading'})
          if (wait.observe('checking',null)) throw Error('YouTube 上传状态未能确认，已暂停；请核对平台，不会自动重新上传')
          await delay(waitOptions.pollMs ?? 650); continue
        }
        if (['uploading','processing'].includes(upload.stage)) seenUpload = true
        if (upload.stage === 'complete') seenUpload = false
        if (seenUpload) {
          const stage = upload.stage === 'uploading' ? 'uploading' : 'processing'
          const percent = Number.isFinite(upload.percent) ? upload.percent : null
          last = stage === 'uploading' ? '视频上传中' + (percent === null ? '' : ' ' + percent + '%') : '等待平台处理视频'
          report('working',last,{stage,percent})
          if (wait.observe(stage,percent)) throw Error(last + '，长时间无进展或已到等待上限；已暂停，可核对后继续，不会重新上传')
          await delay(waitOptions.pollMs ?? 1000); continue
        }
        if (wait.observe('editing',null)) throw Error(last + '，等待已暂停；可继续未完成项')
        if (!coverFiles) coverFiles = (await materials()).files
        const keys = Object.keys(coverFiles)
        const preferred = job.preferredCover || (['bilibili','youtube'].includes(platform) ? 'wide' : 'portrait')
        const fallback = coverFiles[preferred] ? preferred : keys[0]
        const ordered = [...new Set([fallback,...keys])].filter(Boolean)
        let coverMessage = ''
        for (const key of ordered) {
          if (!states.has(key)) states.set(key,{generic:key === fallback,
            allowSingle:Object.keys(require('./cover-profiles.cjs').profiles[platform] || {}).length<=1})
          const state = states.get(key)
          if (state.done || state.unverified) continue
          if (!pending() || wc.getURL() !== href) break
          coverMessage = await advanceCover(wc,href,platform,key,coverFiles[key],state,{
            documentTime,valid:()=>pending() && !paused,
            runScript:script=>bounded(wc.executeJavaScript(script,true)),runCommand:(method,args)=>bounded(wc.debugger.sendCommand(method,args))}) || ''
          if (state.unverified) throw Error('图片已交给平台，尚未读到封面。可查看平台预览或继续检查该封面。')
          if (state.done && state.single) {
            for (const other of keys) if (other !== key) states.set(other,{done:true,unused:true})
          }
          // One modal owns focus. Complete it before opening a different slot.
          if (!state.done && (state.opened || state.sent)) break
        }
        const missing = keys.filter(k => !states.get(k)?.done)
        const names = {wide:'横版封面',portrait:'竖版封面',single:'封面'}
        if (!missing.length) {
          for(const key of keys) {
            const state=states.get(key)
            if(state.unused) continue
            await advanceCover(wc,href,platform,key,coverFiles[key],state,{readOnly:true,documentTime,valid:()=>pending() && !paused,
              runScript:script=>bounded(wc.executeJavaScript(script,true)),runCommand:(method,args)=>bounded(wc.debugger.sendCommand(method,args))})
            if(!state.done) throw Error('封面尚未完成平台回显核对')
          }
          const checked = await execute(href,true,true)
          if (!checked || wc.getURL() !== href || !pending()) continue
          if (checked.conflict) throw Error(checked.conflict)
          if (checked.pending.some(p => p.includes('已有其他内容'))) throw Error(checked.pending.join('、'))
          const scheduleResult=await advanceSchedule(wc,href,platform,schedule,scheduleState,{documentTime,valid:()=>pending() && !paused,
            runScript:script=>bounded(wc.executeJavaScript(script,true))})
          if(scheduleResult && !scheduleResult.verified){
            report('working',scheduleResult.pending,{stage:'scheduling'})
            await delay(waitOptions.pollMs ?? 650);continue
          }
          if(scheduleResult) {
            const again=await advanceSchedule(wc,href,platform,schedule,scheduleState,{readOnly:true,documentTime,valid:()=>pending() && !paused,
              runScript:script=>bounded(wc.executeJavaScript(script,true))})
            if(!again?.verified)throw Error('平台定时尚未完成最终回读')
          }
          if (!checked.pending.length) {
            if(!topics) {
              await verify()
              topics=await selectTopics({wc,platform,href,expected:copy.body,tags,documentTime,
                pending:()=>pending() && !paused,runScript:script=>bounded(wc.executeJavaScript(script,true)),
                runCommand:(name,args)=>bounded(wc.debugger.sendCommand(name,args))})
            }
            topics=await selectTopics({wc,platform,href,expected:copy.body,tags,documentTime,readOnly:true,
              pending:()=>pending() && !paused,runScript:script=>bounded(wc.executeJavaScript(script,true))})
            report('ready','视频、文案' + (keys.length ? '和封面' : '') + '已带入，待审核' + (platform === 'youtube' ? '；请确认儿童内容声明、版权检查和公开范围，最终保存或发布由本人操作' : ''),{stage:'ready',uploadConfirmed:upload.stage==='complete',topics,
              covers:keys.filter(key=>!states.get(key)?.unused).map(key=>({slot:key,status:'verified'})),schedule:scheduleResult})
            return
          }
          if (checked.pending.some(p => p.includes('已有其他内容'))) throw Error(checked.pending.join('、'))
        }
        if (missing.length) {
          last += ' · ' + (coverMessage && coverMessage !== 'done' ? coverMessage : '等待' + missing.map(k=>names[k]).join('、') + '入口或预览')
        }
        report('working',last,{stage:'editing'})
        await delay(650)
      }
    } catch (err) {
      if (!win.isDestroyed()) report('partial', err.message,{stage:blocked?'recovery':'paused'})
    } finally { busy = false }
  }
  run.pause = () => { paused = true }
  run.restart = async () => {
    if (busy) throw Error('请先暂停等待，再核对是否需要重选')
    if (outstanding.size) throw Error('平台上一次请求尚未结束，请先等待或关闭页面核对')
    if (!pending()) throw Error('任务状态已改变，不能重新选入')
    saveCheckpoint({attempted:false})
    sent = false; blocked = false; seenUpload = false
    videoFile = undefined; coverFiles = undefined; documentTime = undefined; uploadURL = undefined
    states.clear()
    for(const key of Object.keys(scheduleState))delete scheduleState[key]
    return run()
  }
  return run
}
module.exports = { createVideoHandoff, draftCopy, videoMaterials, videoRoute, withTopics }
