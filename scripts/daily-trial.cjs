'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {spawn}=require('node:child_process')
const {Store}=require('../src/store.cjs')
const {prepare:prepareRadar}=require('./radar-trial.cjs')

// 只填充全新的样例库，重开时保留使用者在这次试用里的笔记。
function prepare(dir){
  const file=path.join(dir,'studio.sqlite'), fresh=!fs.existsSync(file)
  const {env}=prepareRadar(dir)
  if(fresh){
    const store=new Store(file)
    try{
      const db=store.db,now=Date.now(),H=3600000
      store.atomic(()=>{
        const prior='长任务实测，重试到底花了多少时间？'
        db.prepare("UPDATE topic_candidates SET status='adopted',purpose='long',data=json_set(data,'$.title',?,'$.purpose','long','$.opportunity.purpose','long','$.evidenceNotes',json(?)) WHERE id='stale'")
          .run(prior,JSON.stringify({test:'同一段视频在低峰时段完整运行，重试一次。', material:'上期运行日志 · 第 2 次请求返回超时'}))
        const key=JSON.stringify(['douyin','a','007'])
        const seed={topics:[
          {id:'pool-previous',title:prior,radar:'stale',angle:prior,text:prior,words:['长期内容'],by:'选题雷达',platform:'选题雷达',adopted:true,publishedKey:key,analysisStatus:'downloaded'},
          {id:'pool-peak',title:'高峰期会多等多久？',text:'比较相同视频在高峰和低峰的重试次数与耗时。',angle:'按任务核对等待时间',platform:'我的想法',words:['高峰实测'],by:'我',adopted:false,color:1,analysisStatus:'downloaded'}
        ],active:'',drafts:[],publications:[{key,manual:true,at:now-216*H,platform:'douyin',accountName:'运营样例',title:prior,draftId:'',draftTitle:'',sources:[{id:'pool-previous',title:prior}]}]}
        db.exec('CREATE TABLE IF NOT EXISTS production_state(id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL)')
        db.prepare('INSERT INTO production_state VALUES(1,0,?)').run(JSON.stringify(seed))
        db.prepare("UPDATE native_works SET posted=? WHERE id='work-b'").run(now-26*H)
        const t=now-2*H
        db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run('work-b',t,JSON.stringify({views:635,collects:22,likes:31,comments:6,_times:{views:t,collects:t,likes:t,comments:t},_source:'平台回读'}))
        // 样例的两个时间序列都来自本地固定数据，不冒充平台实测。
        db.prepare('INSERT INTO official_profiles VALUES(?,?,?,?,?,?)').run('a','sample','','运营样例',1296,now)
        for(const [i,n] of [1180,1192,1199,1220,1231,1260,1272,1296].entries()){
          db.prepare('INSERT INTO follower_samples VALUES(?,?,?)').run('a',now-(7-i)*24*H,n)
        }
        for(const [id,h,views,likes,comments,collects] of [
          ['work-a',-130,400,16,2,16],['work-a',-24,485,29,4,49],['work-a',0,526,33,5,53],
          ['work-b',-15,312,12,1,8]
        ]){
          db.prepare('INSERT INTO native_samples VALUES(?,?,?)').run(id,now+h*H,JSON.stringify({views,likes,comments,collects,_source:'示例记录'}))
        }
        db.prepare('UPDATE native_works SET posted=CAST(posted/1000 AS INTEGER)').run()
        for(const [id,bg,accent,topic,sub] of [
          ['007','#263d39','#c1dfae','重试一次','究竟花了多久？'],
          ['008','#452b28','#ffb68b','高峰排队','多等了几分钟？']
        ]){
          const svg='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="660"><rect width="600" height="660" fill="'+bg+'"/><g fill="'+accent+'" font-family="Microsoft YaHei, sans-serif">'+
            '<text x="65" y="112" font-size="32">实测手记  /  '+id+'</text><text x="62" y="252" font-size="86" font-weight="bold">'+topic+'</text><text x="64" y="328" font-size="53">'+sub+'</text>'+
            [44,92,64,110,84,148,168,110,178,144].map((v,i)=>'<rect x="'+(68+i*48)+'" y="'+(560-v)+'" width="30" height="'+v+'" rx="6" opacity="'+(0.28+0.08*i)+'"/>').join('')+'</g></svg>'
          db.prepare('INSERT INTO pictures VALUES(?,?,?,?)').run('cover:a:'+id,'trial','data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'),now)
        }
        require('../src/auto-sample.cjs').setEnabled(db,false)
      })
    }finally{store.db.close()}
  }
  return {env,args:[path.resolve(__dirname,'..'),'--daily-trial']}
}
if(require.main===module){
  const {env,args}=prepare(path.resolve(__dirname,'../.runtime/daily-trial'))
  const child=spawn(require('electron'),args,{env,stdio:'ignore',detached:true})
  child.unref()
}
module.exports={prepare}
