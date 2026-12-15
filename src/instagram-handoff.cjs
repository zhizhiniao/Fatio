const path=require('node:path'),{setTimeout:delay}=require('node:timers/promises')
const {attachMedia}=require('./videos.cjs'),{advanceCover}=require('./video-cover-editor.cjs')
const {advanceSchedule}=require('./video-schedule.cjs'),{reelDom,reelRoute}=require('./instagram-editor.cjs')
function captionFor(job){
  const tags=JSON.parse(job.videoTags || '[]'),used=new Set([...job.body.matchAll(/[#＃]([^\s#＃,，、]+)/gu)].map(m=>m[1]))
  return [job.title,job.body,tags.filter(t=>!used.has(t)).map(t=>'#'+t).join(' ')].filter(Boolean).join('\n').trim()
}
function createReelsHandoff({win,account,job,verify,video,materials,pending,report,checkpoint=()=>({}),saveCheckpoint=()=>{},waitOptions={}}){
  const wc=win.webContents,state={selected:!!checkpoint().attempted},cover={},scheduleState={}
  const copy={caption:captionFor(job)},plan=job.platformSchedule?JSON.parse(job.platformSchedule):null,outstanding=new Set()
  let busy=false,paused=false,blocked=state.selected,documentTime,videoFile,coverFile,coverLoaded=false,href,started,verifiedAt=0
  const bounded=async promise=>{
    outstanding.add(promise);promise.then(()=>outstanding.delete(promise),()=>outstanding.delete(promise));let timer
    try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Instagram 页面响应超时，请核对已有草稿；不会自动重传')),15000)})])}finally{clearTimeout(timer)}
  }
  const valid=()=>pending()&&!paused&&!win.isDestroyed()
  const call=async action=>{
    if(!valid())throw Error('任务状态已改变或已暂停')
    const script='location.href === '+JSON.stringify(href)+(documentTime===undefined?'':' && performance.timeOrigin === '+JSON.stringify(documentTime))+' ? ('+reelDom+')('+JSON.stringify(action)+','+JSON.stringify(copy)+','+JSON.stringify(state)+') : null'
    const mutation=!['read','check'].includes(action)
    if(mutation)state.actionPending=true
    const r=await bounded(wc.executeJavaScript(script,true))
    if(!r||!reelRoute(wc.getURL(),state.selected))throw Error('Instagram 页面已改变，请核对当前稿件')
    if(wc.getURL()!==href){
      if(documentTime!==undefined&&await bounded(wc.executeJavaScript('performance.timeOrigin'))!==documentTime)throw Error('Instagram 投稿页已重新加载，请核对已有草稿')
      href=wc.getURL()
    }
    if(mutation)state.actionPending=false
    if(r.conflict)throw Error(r.conflict)
    for(const k of ['opened','original','originalClicked'])if(r[k])state[k]=true
    return r
  }
  const run=async()=>{
    if(busy||win.isDestroyed())return
    if(blocked||outstanding.size||state.actionPending){report('partial','上次已选入视频或操作结果未知，请先核对 Instagram 已有草稿，再确认是否重选',{stage:'recovery'});return}
    busy=true;paused=false;started=Date.now()
    try{
      while(valid()){
        href=wc.getURL()
        if(!reelRoute(href,state.selected)){report('working','请登录绑定账号并打开 Instagram 新建帖子',{stage:'editing'});if(Date.now()-started>(waitOptions.limitMs ?? 120000))throw Error('等待新建帖子已暂停');await delay(300);continue}
        if(Date.now()-verifiedAt>30000){await bounded(verify());verifiedAt=Date.now();if(wc.getURL()!==href)continue}
        if(!state.selected){
          const s=await call('read')
          if(s.stage!=='select'){const step=await call('open');report('working',step.pending || '等待新建 Reels',{stage:'editing'})}
          else{
            if(s.occupied)throw Error('Instagram 已有稿件或素材，请先核对')
            if(s.empty){
              videoFile=await video();copy.filename=path.basename(videoFile);await bounded(verify())
              if(!valid()||wc.getURL()!==href)continue
              documentTime=s.documentTime;saveCheckpoint({attempted:true,videoId:job.videoId,selectedAt:Date.now()})
              blocked=true;state.selected=true;await bounded(attachMedia(win,account,job,[videoFile]));blocked=false
              report('working','视频已在网页选入，正在准备 Reels；尚未执行分享上传',{stage:'selected'})
            }
          }
        }else{
          if(await bounded(wc.executeJavaScript('performance.timeOrigin'))!==documentTime){blocked=true;throw Error('Instagram 投稿页已重新加载，请先核对已有草稿')}
          const snapshot=await call('read')
          if(snapshot.stage==='crop'&&state.leftCrop){blocked=true;throw Error('Instagram 已返回裁剪步骤，请先核对比例与已有草稿；未自动覆盖或再次前进')}
          if(['cover','caption'].includes(snapshot.stage))state.leftCrop=true
          if(state.preview&&snapshot.video&&state.preview!==snapshot.video)throw Error('Instagram 视频预览已改变，请在平台核对')
          if(snapshot.video)state.preview ||= snapshot.video
          if(snapshot.stage==='cover'){
            if(!coverLoaded){const files=(await materials()).files;coverFile=files.portrait || files.wide || files.single;coverLoaded=true}
            if(coverFile){
              cover.generic=true;cover.allowSingle=true
              const opts={documentTime,valid,runScript:s=>bounded(wc.executeJavaScript(s,true)),runCommand:(m,a)=>bounded(wc.debugger.sendCommand(m,a))}
              const message=await advanceCover(wc,href,'instagram','portrait',coverFile,cover,opts)
              if(cover.unverified)throw Error('Instagram 封面选入结果尚未核对，请先查看平台预览')
              if(!cover.done){report('working',message || '等待 Reels 封面入口或预览',{stage:'editing'});await delay(waitOptions.pollMs ?? 350);continue}
              await advanceCover(wc,href,'instagram','portrait',coverFile,cover,{...opts,readOnly:true})
              if(!cover.done)throw Error('Instagram 封面尚未核对')
            }
            state.coverVerified=true
            const next=await call('next');report('working',next.pending || '封面已核对',{stage:'editing'})
          }else if(snapshot.stage==='caption'){
            const got=await call('fill')
            if(got.captionVerified&&got.loaded&&got.canSubmit){
              const options={documentTime,valid,runScript:s=>bounded(wc.executeJavaScript(s,true))}
              const scheduled=await advanceSchedule(wc,href,'instagram',plan,scheduleState,options)
              if(scheduled&&!scheduled.verified){report('working',scheduled.pending,{stage:'scheduling'});await delay(waitOptions.pollMs ?? 350);continue}
              if(scheduled&&!(await advanceSchedule(wc,href,'instagram',plan,scheduleState,{...options,readOnly:true}))?.verified)throw Error('Instagram 定时未通过最终核对')
              const checked=await call('check');await bounded(verify())
              if(!checked.captionVerified||!checked.loaded||!checked.canSubmit||checked.video!==state.preview)throw Error('Instagram 素材或配文最终核对未通过')
              report('ready','Reels 视频、配文'+(coverFile?'和封面':'')+'已准备；请本人确认音轨、公开范围并点击分享或定时，尚未确认上传发表',{stage:'ready',uploadConfirmed:false,localPrepared:true,covers:coverFile?[{slot:'portrait',status:'verified'}]:[],schedule:scheduled});return
            }
            report('working',got.pending || '等待视频预览加载',{stage:'editing'})
          }else{const r=await call('next');report('working',r.pending || '等待 Reels 编辑步骤',{stage:'editing'})}
        }
        if(Date.now()-started>(waitOptions.limitMs ?? 120000))throw Error('Instagram 准备长时间未完成，已暂停；可核对后继续，不会重传')
        await delay(waitOptions.pollMs ?? 350)
      }
      if(paused)report('partial','已暂停 Reels 准备，保留已选素材',{stage:'paused'})
    }catch(e){if(!win.isDestroyed())report('partial',e.message,{stage:blocked||state.actionPending?'recovery':'paused'})}finally{busy=false}
  }
  run.pause=()=>paused=true
  run.restart=async()=>{
    if(busy||outstanding.size)throw Error('请先暂停并等待旧请求结束，再核对是否需要重选')
    if(!pending())throw Error('任务状态已改变')
    saveCheckpoint({attempted:false});for(const n of Object.keys(state))delete state[n];for(const n of Object.keys(cover))delete cover[n];for(const n of Object.keys(scheduleState))delete scheduleState[n]
    blocked=false;documentTime=undefined;coverFile=undefined;coverLoaded=false;verifiedAt=0;return run()
  }
  return run
}
module.exports={createReelsHandoff,captionFor}
