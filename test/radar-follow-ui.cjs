'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { _electron } = require('playwright')
const { Store } = require('../src/store.cjs')
const { prepare } = require('../scripts/radar-trial.cjs')

async function run(){
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'fatio-follow-'))
  const {env,args}=prepare(dir)
  const store = new Store(path.join(dir,'studio.sqlite'))
  const {db} = store
  let app
  try {
    const {contentId:content,next}=db.prepare("SELECT contentId,next FROM content_reviews WHERE confirmed=1").get()
    app=await _electron.launch({args:[...args,'--disable-renderer-backgrounding','--disable-background-timer-throttling'],env})
    const p=await app.firstWindow(), errors=[]
    p.setDefaultTimeout(9000)
    p.on('pageerror',e=>errors.push(e.message))
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0]; w.hide(); w.webContents.setBackgroundThrottling(false);w.setContentSize(1340,850)})
    const click=async sel=>p.locator(sel).first().evaluate(el=>{if(el.disabled)throw Error('控件未就绪');el.click()})
    const wait=async sel=>p.locator(sel).first().waitFor()
    const shot=async name=>{
      if(!process.env.FATIO_TEST_SHOTS)return
      const snapshot=await p.evaluate(()=>{
        const copy=document.documentElement.cloneNode(true)
        copy.querySelectorAll('script,iframe,webview,#toast').forEach(x=>x.remove())
        for(const el of copy.querySelectorAll('link[href],img[src]')){
          const key=el.hasAttribute('href')?'href':'src'
          el.setAttribute(key,new URL(el.getAttribute(key),location.href).href)
        }
        const fields=document.querySelectorAll('input,textarea,select')
        copy.querySelectorAll('input,textarea,select').forEach((el,i)=>{
          if(el.tagName==='SELECT')Array.from(el.options).forEach((o,k)=>o.toggleAttribute('selected',k===fields[i].selectedIndex))
          else if(el.tagName==='TEXTAREA')el.textContent=fields[i].value
          else el.setAttribute('value',fields[i].value)
        })
        return '<!DOCTYPE html>'+copy.outerHTML
      })
      await fs.writeFile(path.join(process.env.FATIO_TEST_SHOTS,name+'.html'),snapshot)
      console.log('Recorded',name)
    }
    await wait('.rd-head')
    assert.match(await p.locator('.rd-head').innerText(),/本地试用 · 示例数据/)
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dir)
    await wait('.fx-inspected[data-card=topic]')
    assert.match(await p.locator('.fx-inspected').innerText(),/仅作线索/)
    assert.deepEqual(await p.evaluate(()=>radar.today.bench.map(c=>c.id).sort()),['echo','stale'])
    await shot('04-雷达推荐')
    await click('[data-shortlist]')
    await wait('.fx-inspected[data-card=topic] [data-rd=continue]')
    assert.equal(await p.evaluate(()=>radarFind('echo').selectionReason),'同一原作已有选题')
    await click('[data-tab=follow][data-rd=tab]')
    assert.match(await p.locator('[data-follow=later]').innerText(),/要先实测.*还缺素材/)
    await click('[data-follow=topic] [data-rd=continue]')
    await wait('[data-link-published]')
    await click('[data-link-published]')
    await p.locator('[data-choose-receipt]').filter({hasText:'长任务实测'}).evaluate(el=>el.click())
    await wait('#receipt-confirm')
    await shot('05-关联确认')
    await click('#receipt-confirm')
    await wait('[data-receipt-review]')
    await click('#prod-close')
    await click('[data-nav=radar]')
    await wait('[data-follow=topic] [data-rd=compare]')
    await click('[data-rd=compare]')
    await p.locator('.rd-compare').getByText(/收藏 46/).waitFor()
    const summary=await p.locator('[data-follow=topic]').innerText()
    assert.match(summary,/收藏 13/)
    assert.ok(summary.includes(next))
    await shot('06-运营跟进')
    await click('[data-tab=today][data-rd=tab]')
    await p.locator('[data-select-card]').selectOption('echo')
    assert.ok((await p.locator('.fx-inspected').innerText()).includes(next))
    await click('.fx-inspected [data-rd=review]')
    await wait('#content-next')
    assert.equal(await p.locator('#content-next').inputValue(),next)
    db.prepare('UPDATE content_reviews SET confirmed=0 WHERE contentId=?').run(content)
    await p.evaluate(async()=>{await navigate('radar')})
    await p.waitForFunction(()=>document.body.dataset.screen==='radar' && radar.progress.get('topic')?.publications[0]?.confirmedNext==='')
    assert.ok(!(await p.locator('.fx-inspected').innerText()).includes(next))
    assert.deepEqual(errors,[])
    console.log('PASS 雷达去重、待补证据、从原题确认关联、24 小时与 7 天收藏、已确认复盘回查及撤销')
  } finally {
    if(app){
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
      await app.close().catch(()=>{})
    }
    db.close()
    await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
