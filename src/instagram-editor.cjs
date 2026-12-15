// Serialized into the isolated official page. Only recognized creation steps are writable.
function reelDom(action,copy,state){
  const visible=n=>!!n&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden'&&!n.closest('[hidden],[aria-hidden=true]')
  const all=(n,s)=>[...n.querySelectorAll(s)].filter(visible),one=ns=>ns.length===1?ns[0]:null
  const text=n=>String(n?.innerText ?? n?.textContent ?? '').trim()
  const leaf=ns=>ns.filter(n=>!ns.some(c=>c!==n&&n.contains(c)))
  const controls=(n,re)=>leaf(all(n,'button,[role=button],[role=menuitem],[role=menuitemradio],[role=option]').filter(n=>!n.disabled&&n.getAttribute('aria-disabled')!=='true'&&n.getAttribute('type')!=='submit'&&re.test(text(n))))
  const dialogs=all(document,'[role=dialog]').filter(n=>/^(创建新帖子|Create new post|裁剪|Crop|编辑|Edit|新 Reels|New reel|New post|新帖子)$/i.test(text(n.querySelector('h1,h2,[role=heading]'))))
  if(dialogs.length>1)return {pending:'Instagram 同时存在多个投稿对话框，请先核对'}
  const dialog=dialogs[0]
  if(!dialog){
    if(state.selected) return {conflict:'Instagram 投稿对话框已关闭或改变，请核对已有草稿；不会重新上传'}
    if(action==='read')return {stage:'closed'}
    const posts=controls(document,/^(帖子|Post)$/i).filter(n=>n.closest('[role=menu]'))
    if(posts.length===1){posts[0].click();return {pending:'等待创建帖子对话框'}}
    if(state.opened)return {pending:'请在 Instagram“创建”菜单选择“帖子”'}
    const svgs=all(document,'svg[aria-label="新帖子"],svg[aria-label="New post"]')
    const buttons=[...new Set(svgs.map(n=>n.closest('button,[role=button]')).filter(Boolean))]
    if(buttons.length===1){buttons[0].click();return {opened:true,pending:'正在打开 Instagram 创建菜单'}}
    return {pending:'请在 Instagram 打开“创建→帖子”'}
  }
  dialog.setAttribute('data-fatio-reels','active')
  const caption=one(all(dialog,'[contenteditable=true][role=textbox],textarea[aria-label*="caption" i],textarea[aria-label*="配文"]'))
  const files=[...dialog.querySelectorAll('input[type=file]')].filter(n=>!n.disabled&&/video/i.test(n.accept))
  const title=text(dialog.querySelector('h1,h2,[role=heading]'))
  const coverInputs=[...dialog.querySelectorAll('input[type=file]')].filter(n=>!n.disabled&&/image/i.test(n.accept)&&!/video/i.test(n.accept))
  const stage=caption?'caption':/^(Edit|编辑)$/i.test(title)||coverInputs.length?'cover':/^(Crop|裁剪)$/i.test(title)?'crop':'select'
  if(stage==='cover'&&coverInputs.length===1){
    let n=coverInputs[0].parentElement
    for(let i=0;n&&n!==dialog&&i<4;i++,n=n.parentElement){
      if(n.querySelectorAll('input[type=file]').length===1&&(n.querySelector('img')||/封面照片|Cover photo/i.test(text(n)))){n.setAttribute('data-fatio-reel-cover','');break}
    }
  }
  const videoNode=one(all(dialog,'video')),video=videoNode?.currentSrc || ''
  if(action==='read')return {stage,documentTime:performance.timeOrigin,empty:files.length===1&&!files[0].files.length,
    occupied:files.some(n=>n.files.length)||!!caption&&(caption.value||text(caption))||!!video,video,loaded:!!videoNode&&videoNode.readyState>=2}
  if(files.some(n=>n.files.length&&n.files[0].name!==copy.filename))return {conflict:'Instagram 已换成其他视频，请在平台核对'}
  const alerts=all(dialog,'[role=alert]').map(text).filter(Boolean)
  if(alerts.some(s=>/失败|无法|error|failed|couldn.t/i.test(s)))return {conflict:alerts.join('；').slice(0,160)}
  if(stage==='select')return {stage,pending:'等待 Instagram 解析所选视频'}
  if(stage==='crop'){
    const crop=one(all(dialog,'svg[aria-label="选择“裁剪”"],svg[aria-label="Select crop"],svg[aria-label="Select Crop"]'))?.closest('button,[role=button]')
    if(!state.original){
      const options=controls(document,/^(原版|Original)$/i).filter(n=>n.closest('[role=menu],[role=listbox]'))
      const option=one(options)
      if(option){
        if(option.getAttribute('aria-checked')==='true'||option.getAttribute('aria-selected')==='true'){
          if(crop)crop.click();return {stage,original:true,pending:'已核对使用原版比例'}
        }
        if(state.originalClicked)return {stage,pending:'平台尚未确认原版裁剪比例，请在平台核对'}
        option.click();return {stage,originalClicked:true,pending:'等待原版比例回显'}
      }
      if(crop){crop.click();return {stage,pending:'正在核对视频裁剪比例'}}
      return {stage,pending:'未识别原版比例控件，请在平台核对'}
    }
  }
  if(action==='next'&&(stage==='crop'&&state.original||stage==='cover'&&state.coverVerified)){
    const next=one(controls(dialog,/^(继续|下一步|Next)$/i))
    if(next){next.click();return {stage,pending:'等待 Instagram 下一步',advanced:true}}
    return {stage,pending:'未找到唯一的“下一步”，请在平台核对'}
  }
  if(stage==='caption'){
    if(!state.original || !state.coverVerified)return {conflict:'投稿步骤或已核对的素材已改变，请核对后重新准备'}
    const before=String(caption.value ?? text(caption)).replace(/\r\n/g,'\n').replace(/\u200b/g,'').trim()
    if(before&&before!==copy.caption)return {conflict:'Instagram 配文已有其他内容，未覆盖'}
    if(!before&&action==='fill'){
      caption.focus()
      if(caption.isContentEditable)document.execCommand('insertText',false,copy.caption)
      else{Object.getOwnPropertyDescriptor(Object.getPrototypeOf(caption),'value').set.call(caption,copy.caption);caption.dispatchEvent(new Event('input',{bubbles:true}))}
    }
    const actual=String(caption.value ?? text(caption)).replace(/\r\n/g,'\n').replace(/\u200b/g,'').trim()
    const shares=controls(dialog,/^(分享|Share|预设发布时间|Schedule)$/i)
    const busy=all(dialog,'[role=progressbar],[aria-busy=true]').length>0
    // Mark only an explicit scheduling block, never the surrounding creation form.
    const labels=leaf(all(dialog,'label,span,div').filter(n=>/^(定时发布内容|Schedule this post|Schedule post)$/i.test(text(n))))
    if(labels.length===1){let n=labels[0];for(let i=0;n&&n!==dialog&&i<5;i++,n=n.parentElement)if(n.querySelector('input[role=switch],input[type=checkbox]')&&n.querySelector('input[type=date],input[aria-label=Hours]')){n.setAttribute('data-fatio-reel-schedule','');break}}
    return {stage,captionVerified:actual===copy.caption,video,loaded:!!videoNode&&videoNode.readyState>=2,canSubmit:shares.length===1&&!busy,
      pending:actual!==copy.caption?'等待配文一致回显':shares.length!==1||busy?'请在 Instagram 核对素材处理与分享状态':''}
  }
  return {stage,video}
}
function reelRoute(raw,after=false){
  try{const u=new URL(raw);return u.origin==='https://www.instagram.com'&&!u.username&&!u.password&&!u.hash&&
    ![...u.searchParams.keys()].some(k=>/^(edit|id|media_id|draft_id)$/i.test(k))&&
    (u.pathname==='/'||new RegExp('^/create/'+(after?'(?:select|style|details)':'select')+'/?$').test(u.pathname))}catch{return false}
}
module.exports={reelDom,reelRoute}
