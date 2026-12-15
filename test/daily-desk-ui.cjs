'use strict'
const { _electron }=require('playwright')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const assert=require('node:assert/strict')
const {prepare}=require('../scripts/daily-trial.cjs')
const root=process.env.FATIO_TEST_SHOTS
async function run(){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'fatio-daily-'))
  const {env,args}=prepare(dir)
  const errors=[]
  let app,p,step='启动'
  const launch=async()=>{
    app=await _electron.launch({args:[...args,'--disable-background-timer-throttling','--disable-renderer-backgrounding'],env,timeout:15000})
    p=await app.firstWindow()
    p.setDefaultTimeout(6200)
    p.on('pageerror',e=>errors.push(e.message))
    assert.equal(await app.evaluate(({app})=>app.getPath('userData')),dir)
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.hide();w.webContents.setBackgroundThrottling(false);w.setContentSize(1360,870)})
  }
  const stop=async()=>{
    if(!app)return
    await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
    await app.close().catch(()=>{})
    app=null
  }
  const shot=async name=>{
    if(!root)return
    const bytes=await p.screenshot({timeout:3500,animations:'disabled',scale:'css'}).catch(()=>null)
    if(bytes?.length>3000)await fs.writeFile(path.join(root,name+'.png'),bytes)
    else {
      const html=await p.evaluate(()=>{
        const clone=document.documentElement.cloneNode(true)
        clone.querySelectorAll('script,webview,iframe,#toast').forEach(e=>e.remove())
        for(const el of clone.querySelectorAll('link[href],img[src]')){
          const attr=el.hasAttribute('href')?'href':'src'
          el.setAttribute(attr,new URL(el.getAttribute(attr),location.href).href)
        }
        return '<!doctype html>'+clone.outerHTML
      })
      await fs.writeFile(path.join(root,name+'.html'),html)
    }
  }
  const wait=s=>p.locator(s).first().waitFor()
  const click=async s=>{await wait(s);await p.locator(s).first().click({timeout:4500})}
  const fill=(s,v)=>p.locator(s).fill(v)
  const note='3 次任务有 1 次在编码阶段卡住。'
  const prior='补一组相同任务在高峰时段的对照。'
  const follow='[data-follow=later] '
  try{
    await launch()
    step='首页与实测'
    await wait('[data-daily=note]')
    await shot('02-今天先做')
    if(process.argv.includes('--home')){
      step='首页直接复用和撤销'
      await click('[data-daily=prior][data-source=work-a]')
      await wait('[data-daily=prior][data-source=""]')
      await click('[data-daily=prior][data-source=""]')
      await wait('[data-daily=prior][data-source=work-a]')
      step='任务优先级'
      const results=await p.evaluate(()=>{
        const now=Date.now(), day=86400000, make=(id,status,offset)=>({id,accountId:'a',title:id,status,created:now+offset*day,due:now+offset*day})
        data.jobs=[1,2,3,4].map(n=>make('排期'+n,'queued',n))
        data.jobs.push(make('历史任务','uncertain',-31),make('需本人处理的失败','failed',-3))
        renderHome()
        const failure=document.querySelector('.day-main h2').textContent
        const backlog=document.querySelector('.day-history summary').textContent
        data.jobs.push(make('待手动发表','waiting',-1))
        renderHome()
        return [failure,backlog,document.querySelector('.day-main h2').textContent]
      })
      assert.deepEqual(results,['需本人处理的失败','历史待核对 · 1','待手动发表'])
      assert.deepEqual(errors,[])
      console.log('PASS 首页直接采用与撤销，四条排期未遮住失败，到期待发表优先，超过三十天单独列出')
      return
    }
    await click('[data-daily=note]')
    await fill('#evidence-editor [name=test]',note)
    await click('#evidence-form [type=submit]')
    await p.locator('[data-daily=note]').filter({hasText:'补素材'}).first().waitFor()
    await stop()
    step='重新启动后补素材'
    await launch()
    await click('[data-daily=note]')
    assert.equal(await p.locator('#evidence-editor [name=test]').inputValue(),note)
    await click('#evidence-related summary')
    await click('[data-reference="0"]')
    assert.match(await p.locator('#evidence-editor [name=material]').inputValue(),/上期运行日志/)
    await shot('03-上期记录')
    await click('#evidence-form [type=submit]')
    await wait('[data-daily=compose]')
    step='作品详情反向核对'
    await click('[data-action=native-detail][data-id=work-b]')
    await click('[data-origin-work=work-b]')
    await click('[data-choose-topic=pool-peak]')
    await click('#receipt-confirm')
    await p.locator('#modalBody .rd-compare').filter({hasText:'635'}).waitFor()
    assert.match(await p.locator('#modalBody .receipt-source').innerText(),/高峰期会多等多久/)
    await shot('04-作品反查')
    await click('#modalBody [data-unlink-receipt]')
    await click('#receipt-confirm')
    await wait('[data-choose-topic=pool-peak]')
    await click('#prod-close')
    console.log('PASS 首页两次操作保存实测、独立目录重启、仅剩素材、引用已有材料、从作品详情三步确认原题、查看采样与撤销')
    step='确认行动进入新题'
    await click('[data-stage=production]')
    await click('[data-nav=radar]')
    await click('[data-rd=tab][data-tab=follow]')
    await wait(follow+'[data-rd=prior]')
    assert.match(await p.locator('[data-follow=later]').innerText(),/高峰时段的对照/)
    await click(follow+'[data-rd=prior]')
    await wait(follow+'[data-rd=prior][data-work=""]')
    await shot('05-采用上期行动')
    await click(follow+'[data-rd=compose]')
    await click('[data-pool-tab-view=evidence]')
    const evidence=await p.locator('.idea-evidence').innerText()
    for(const s of [note,'上期运行日志',prior,'视频生成失败'])assert.ok(evidence.includes(s),s)
    step='撤销采用不影响本人记录'
    await click('[data-nav=radar]')
    await click(follow+'[data-rd=prior][data-work=""]')
    await wait(follow+'[data-rd=prior][data-work=work-a]')
    await click(follow+'[data-rd=continue]')
    await click('[data-pool-tab-view=evidence]')
    const updated=await p.locator('.idea-evidence').innerText()
    assert.ok(!updated.includes(prior) && updated.includes(note))
    step='撤销上期确认后直达选题池'
    await click('[data-nav=radar]')
    await click(follow+'[data-rd=prior][data-work=work-a]')
    await wait(follow+'[data-rd=prior][data-work=""]')
    await click(follow+'[data-rd=review]')
    await wait('#content-confirmed')
    assert.equal(await p.locator('#content-confirmed').isChecked(),true)
    await p.locator('#content-confirmed').uncheck()
    await click('#content-notes button')
    await p.locator('#content-notes-message').filter({hasText:'已保存在发条'}).waitFor()
    await click('[data-stage=operations]')
    await click('[data-nav=home]')
    await click('[data-daily=continue][data-key=later]')
    await click('[data-pool-tab-view=evidence]')
    const revoked=await p.locator('.idea-evidence').innerText()
    assert.ok(revoked.includes(note)&&!revoked.includes(prior),'直达制作页必须同步上期撤销')
    console.log('PASS 人工撤销确认后，从工作台直达选题池，旧行动消失，本期实测不变')
    assert.deepEqual(errors,[])
    console.log('PASS 复盘行动按课纲复用、实测/素材/原话带入构思、撤销仅清行动，控制台无页面错误')
  }catch(e){
    console.error('失败阶段',step,errors,e.message)
    if(p&&!p.isClosed()){
      console.error(await p.evaluate(()=>[location.hash,document.body.dataset.screen,document.querySelector('#toast')?.textContent,document.querySelector('#evidence-status')?.textContent,document.querySelector('#today-action')?.innerText.slice(0,200),document.querySelector('dialog[open]')?.id]))
      await shot('失败-'+step).catch(()=>{})
    }
    throw e
  }finally{
    await stop()
    if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('fatio-daily-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})
