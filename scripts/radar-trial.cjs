'use strict'
// 与日常账号、作品和登录分区隔离，试用资料只在本项目的 .runtime 中保留。
const path = require('node:path')
const fs = require('node:fs')
const { spawn } = require('node:child_process')
const { Store } = require('../src/store.cjs')
const seedRadar = require('../test/radar-fixture.cjs')

function prepare(dir) {
  const file=path.join(dir,'studio.sqlite')
  if(!fs.existsSync(file)){
    fs.mkdirSync(dir,{recursive:true})
    const store=new Store(file)
    try {
      seedRadar(store)
      store.db.prepare('INSERT INTO native_works(id,accountId,platform,itemId,title,url,status,posted,seen) VALUES(?,?,?,?,?,?,?,?,?)')
        .run('work-b','a','douyin','008','换一个高峰时段，重试次数会增加吗？','https://example.org/video/8','已发布',Date.now()-3600000,Date.now())
    }finally{store.db.close()}
  }
  const env={...process.env,FATIO_TEST_DATA:dir,FATIO_TEST_STARTUP_REFRESH:'0',FATIO_TEST_STARTUP_HEALTH:'0',FATIO_TEST_AUTO_REVIEW:'0'}
  delete env.ELECTRON_RUN_AS_NODE
  return {env,args:[path.resolve(__dirname,'..'),'--radar-trial']}
}

if(require.main===module){
  const dir=path.resolve(__dirname,'../.runtime/radar-trial')
  const {env,args}=prepare(dir)
  const child=spawn(require('electron'),args,{env,stdio:'ignore',detached:true})
  child.unref()
}
module.exports={prepare}
