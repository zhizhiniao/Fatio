const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../src/store.cjs')
const { UploadWait, transferState, saveTransfer, restoredTransfers } = require('../src/video-upload.cjs')
const { createVideoHandoff } = require('../src/video-handoff.cjs')

test('an upload making progress is not stopped at the old two-minute cutoff', () => {
  const wait = new UploadWait(1024 ** 3)
  assert.equal(wait.observe('uploading', 10, 0), false)
  assert.equal(wait.observe('uploading', 20, 180000), false)
  assert.equal(wait.observe('uploading', 25, 360000), false)
  assert.equal(wait.observe('uploading', 25, 660000), true)
})
test('repeated or regressing percentages do not reset the inactivity timer', () => {
  const wait = new UploadWait(1024 ** 3)
  wait.observe('uploading', 50, 0)
  assert.equal(wait.observe('uploading', 40, 299000), false)
  assert.equal(wait.observe('uploading', 50, 300000), true)
})
test('processing has a separate waiting allowance and a finite ceiling', () => {
  const wait = new UploadWait()
  wait.observe('uploading', 90, 0)
  assert.equal(wait.observe('processing', 100, 120000), false)
  assert.equal(wait.observe('processing', 100, 300000), false)
  assert.equal(wait.observe('processing', 100, 720000), true)
})
test('small uploads and missing editor controls still have finite waiting limits', () => {
  const wait = new UploadWait()
  wait.observe('uploading', 1, 0)
  for(let t=60000; t<900000; t+=60000) assert.equal(wait.observe('uploading', t/60000+1, t), false)
  assert.equal(wait.observe('uploading', 20, 900000), true)
  const editor = new UploadWait()
  editor.observe('editing', null, 0)
  assert.equal(editor.observe('editing', null, 120000), true)
})
test('a persisted attempt blocks a new window before any upload or page mutation', async () => {
  let uploads = 0
  const reports = []
  const run = createVideoHandoff({win:{isDestroyed:()=>false,webContents:{}},account:{platform:'douyin'},job:{title:'测试',body:'正文',videoTags:'[]'},
    checkpoint:()=>({attempted:true}),video:()=>{uploads++;throw Error('must not upload')},report:(...r)=>reports.push(r)})
  await run()
  await run()
  assert.equal(uploads,0)
  assert.equal(reports.at(-1)[0],'partial')
  assert.equal(reports.at(-1)[2].stage,'recovery')
})
test('persisted transfer attempts restore as recovery and exclude completed jobs', () => {
  const store = new Store(':memory:')
  try {
    const a=store.addAccount({platform:'douyin',identity:'owner',name:'测试',mode:'web'})
    const d=store.save({title:'测试',body:'正文',xText:'',targets:[a.id]})
    const [id]=store.queue(d.id,d.revision,null)
    store.transition(id,['queued'],'waiting')
    saveTransfer(store.db,id,{attempted:true,videoId:'content-hash'})
    saveTransfer(store.db,id,{selectedAt:123})
    assert.equal(transferState(store.db,id).attempted,true)
    assert.equal(restoredTransfers(store.db)[id].stage,'recovery')
    store.transition(id,['waiting'],'published')
    assert.equal(restoredTransfers(store.db)[id],undefined)
  } finally {store.db.close()}
})
test('attempt protection survives closing and reopening the database', () => {
  const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp,'fatio-upload-'))
  const file = path.join(root,'studio.sqlite')
  let store, id
  try {
    store = new Store(file)
    const a=store.addAccount({platform:'douyin',identity:'owner',name:'测试',mode:'web'})
    const d=store.save({title:'测试',body:'正文',xText:'',targets:[a.id]})
    ;[id]=store.queue(d.id,d.revision,null)
    store.transition(id,['queued'],'waiting')
    saveTransfer(store.db,id,{attempted:true})
    store.db.close(); store=null
    store = new Store(file)
    assert.equal(transferState(store.db,id).attempted,true)
    assert.equal(restoredTransfers(store.db)[id].stage,'recovery')
  } finally {
    if(store) store.db.close()
    assert.equal(path.dirname(fs.realpathSync(root)),temp)
    fs.rmSync(root,{recursive:true,force:true,maxRetries:4})
  }
})
test('changing status labels cannot extend a single automatic wait indefinitely', () => {
  const wait = new UploadWait(1024 ** 4)
  wait.observe('uploading',1,0)
  assert.equal(wait.observe('processing',100,4*3600000),true)
})
