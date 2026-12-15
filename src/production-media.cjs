'use strict'
const {platformLabel}=require('./benchmark-platforms.cjs')
const fs = require('node:fs/promises')
const path = require('node:path')
const {execFile} = require('node:child_process')
const {randomUUID,createHash} = require('node:crypto')
const run = require('node:util').promisify(execFile)

async function command(executable,args,options={}) {
  try {
    const {lines,channel='stderr',...settings}=options
    const result=run(executable,args,{windowsHide:true,timeout:600000,maxBuffer:8*1024*1024,encoding:'utf8',...settings})
    if(lines)require('node:readline').createInterface({input:result.child[channel]}).on('line',lines)
    const {stdout}=await result
    return stdout
  } catch(e) {
    if(e.code==='ENOENT') throw Error('找不到处理器 '+path.basename(executable)+'，请在制作设置中核对。')
    const last=String(e.stderr||e.message).trim().split(/\r?\n/).slice(-2).join(' ').replace(/https?:\/\/\S+/g,'[来源地址]')
    throw Error(path.basename(executable)+' · '+last.slice(-400))
  }
}

async function savePlatformVideo(raw,out,fetcher){
  const domains=['douyinvod.com','douyin.com','douyincdn.com','bytecdn.cn','xhscdn.com','xiaohongshu.com']
  for(let i=0;i<4;i++){
    const url=new URL(raw)
    if(url.protocol!=='https:'||url.port||url.username||url.password||!domains.some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))throw Error('媒体地址不是平台视频地址')
    const response=await fetcher(url.href,{redirect:'manual',signal:AbortSignal.timeout(120000)})
    if(response.status>=300&&response.status<400){
      await response.body?.cancel();raw=new URL(response.headers.get('location'),url);continue
    }
    if(!response.ok||!response.body||!/^video\/|^application\/octet-stream/i.test(response.headers.get('content-type')||'')){
      await response.body?.cancel();throw Error('平台未返回视频')
    }
    const range=response.headers.get('content-range')?.match(/^bytes 0-(\d+)\/(\d+)$/i)
    if(response.status===206&&(!range||Number(range[1])+1!==Number(range[2]))){
      await response.body.cancel();throw Error('平台仅返回了部分视频')
    }
    const expected=Number(range?.[2]||response.headers.get('content-length'))
    const file=await fs.open(out,'wx')
    let size=0
    try{for await(const chunk of response.body){
      size+=chunk.length;if(size>1024**3)throw Error('视频超过 1 GB')
      await file.writeFile(chunk)
    }}finally{await file.close()}
    if(!size||(expected>0&&size!==expected))throw Error('视频未传输完整')
    return
  }
  throw Error('平台视频重定向过多')
}

async function verifyVideo(file){
  const track=await command('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_type','-of','csv=p=0',file])
  if(track.trim()!=='video')throw Error('下载内容没有可读取的视频轨道')
}

class ProductionMedia {
  constructor(db,root,fetchMedia=(_profile,url,opts)=>fetch(url,opts),douyinDownloads){
    this.fetchMedia=fetchMedia
    this.douyinDownloads=douyinDownloads
    this.db=db
    this.downloads=path.join(root,'production','downloads')
    this.cache=path.join(root,'production','cache')
    this.running=new Map()
    db.exec("CREATE TABLE IF NOT EXISTS production_assets(id TEXT PRIMARY KEY,source TEXT UNIQUE NOT NULL,meta TEXT NOT NULL,raw TEXT NOT NULL DEFAULT '')")
  }
  list(){return this.db.prepare('SELECT * FROM production_assets ORDER BY rowid DESC').all().map(r=>({...JSON.parse(r.meta),assetId:r.id,source:r.source}))}
  async extract(profile,video,repo,localFile,preview=false){
    const author=repo.profile(profile), url=repo.workUrl(profile,video), key=author.platform+':'+video
    const taskKey=(preview?'preview:':'extract:')+key
    if(this.running.has(taskKey))return this.running.get(taskKey)
    const task=this.download(key,author,video,url,repo,localFile,preview).finally(()=>this.running.delete(taskKey))
    this.running.set(taskKey,task)
    return task
  }
  async download(key,author,video,url,repo,localFile,preview){
    await fs.mkdir(this.downloads,{recursive:true})
    const existing=this.db.prepare('SELECT id FROM production_assets WHERE source=?').get(key)
    const id=existing?.id||randomUUID(),file=path.join(this.downloads,id+'.mp4')
    if(existing && await fs.stat(file).catch(()=>null))return preview?'studio-media://production/'+id:id
    const cacheId=createHash('sha256').update(key).digest('hex')
    const previewFile=path.join(this.cache,'preview-'+cacheId+'.mp4')
    const cached=!localFile&&await fs.stat(previewFile).catch(()=>null)
    if(preview&&cached?.size)return 'studio-media://preview/'+cacheId
    await fs.mkdir(this.cache,{recursive:true})
    const tmp=await fs.mkdtemp(path.join(this.cache,'incoming-'))
    try{
      const row=repo.list().videos.find(v=>v.profile===author.id&&v.id===video)
      if(!row)throw Error('该作品已移除')
      const extra=JSON.parse(row.metadata||'{}')
      const out=path.join(tmp,'video.mp4')
      const fromDouyin=!localFile&&author.platform==='douyin'
      if(localFile)await command('ffmpeg',['-nostdin','-v','error','-i',localFile,'-map','0:v:0','-map','0:a?','-c','copy',out])
      else if(cached?.size)await fs.copyFile(previewFile,out)
      else if(fromDouyin){
        const urls=await this.douyinDownloads(author,video)
        for(const [i,address] of urls.entries()){
          try{
            await savePlatformVideo(address,out,(u,opts)=>this.fetchMedia(author,u,opts))
            await verifyVideo(out)
            break
          }
          catch(e){
            await fs.rm(out,{force:true})
            if(i===urls.length-1)throw Error('抖音提供的下载地址未能保存视频。'+e.message)
          }
        }
      }
      else{
        let direct=false
        if(extra.media){
          try{await savePlatformVideo(extra.media,out,(url,opts)=>this.fetchMedia(author,url,opts));direct=true}
          catch{await fs.unlink(out).catch(()=>{})}
        }
        if(!direct)await command('yt-dlp',['--ignore-config','--no-playlist','--no-progress','--retries','1','--socket-timeout','20','--max-filesize','1G','--remux-video','mp4','-o',path.join(tmp,'video.%(ext)s'),'--',url])
      }
      const stat=await fs.stat(out)
      if(!stat.size)throw Error('没有取得视频文件')
      if(!fromDouyin)await verifyVideo(out)
      if(preview){
        await fs.rename(out,previewFile)
        return 'studio-media://preview/'+cacheId
      }
      const meta={title:row.title,description:row.description,url,by:author.name||author.uid,platform:platformLabel(author.platform),words:[...new Set([...(extra.tags||[]),...author.tags.split(/[,，、]/)].filter(Boolean))],coverUrl:extra.cover,size:stat.size}
      await fs.rename(out,file)
      this.db.prepare('INSERT INTO production_assets(id,source,meta) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET meta=excluded.meta').run(id,key,JSON.stringify(meta))
      return id
    }finally{if(path.dirname(path.resolve(tmp))===path.resolve(this.cache)&&/^incoming-[a-zA-Z0-9]+$/.test(path.basename(tmp)))await fs.rm(tmp,{recursive:true,force:true})}
  }
  file(id){
    if(!this.db.prepare('SELECT id FROM production_assets WHERE id=?').get(id))throw Error('请先下载这条作品')
    return path.join(this.downloads,id+'.mp4')
  }
  async frameCover(id){
    const key='production-cover:asset:'+id
    const cached=this.db.prepare('SELECT image FROM pictures WHERE id=?').get(key)
    if(cached)return cached.image
    try{
      const bytes=await command('ffmpeg',['-nostdin','-v','error','-i',this.file(id),'-map','0:v:0','-frames:v','1','-vf','scale=400:-2','-c:v','mjpeg','-f','image2pipe','pipe:1'],{encoding:'buffer',timeout:10000})
      if(!bytes.length)return null
      const image='data:image/jpeg;base64,'+bytes.toString('base64')
      this.db.prepare('INSERT OR IGNORE INTO pictures(id,fingerprint,image,checked) VALUES(?,?,?,?)').run(key,id,image,Date.now())
      return image
    }catch{return null}
  }
  async transcribe(id,settings,progress=()=>{}){
    const file=this.file(id)
    const cached=this.db.prepare('SELECT raw FROM production_assets WHERE id=?').get(id)
    if(cached.raw){
      progress('使用已保存的逐字稿',1,1)
      return cached.raw
    }
    progress('正在提取音频',0,0)
    const duration=Number(await command('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file]).catch(()=>0))
    await fs.mkdir(this.cache,{recursive:true})
    const audio=path.join(this.cache,id+'.wav')
    await command('ffmpeg',['-nostdin','-v','error','-y','-progress','pipe:1','-i',file,'-vn','-ac','1','-ar','16000',audio],{
      channel:'stdout',lines(line){
        const time=/^out_time_us=(\d+)$/.exec(line)
        if(time&&duration>0)progress('正在提取音频',0,Math.min(.99,Number(time[1])/1e6/duration))
      }
    })
    progress('正在加载语音模型并转写',1,0)
    const program=await fs.readFile(path.join(__dirname,'production-asr.py'),'utf8')
    const raw=(await command(settings.python||'python',['-X','utf8','-c',program,audio,settings.speechModel||'small'],{
      lines(line){
        const match=/^FATIO_ASR (\d+)$/.exec(line)
        if(match)progress('正在转写语音',1,Math.min(.99,Number(match[1])/100))
      }
    })).trim()
    if(!raw)throw Error('转写处理器没有识别出旁白')
    this.db.prepare('UPDATE production_assets SET raw=? WHERE id=?').run(raw,id)
    return raw
  }
  async usage(dir){
    const items=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])
    let size=0
    for(const item of items)if(item.isFile())size+=(await fs.stat(path.join(dir,item.name)).catch(()=>({size:0}))).size
    else if(item.isDirectory()&&/^incoming-[a-zA-Z0-9]+$/.test(item.name))size+=await this.usage(path.join(dir,item.name))
    return size
  }
}
module.exports={ProductionMedia,command}
