'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { _electron } = require('playwright')
const { Store } = require('../src/store.cjs')
const { Library } = require('../src/library.cjs')
const { TopicRadar } = require('../src/topic-radar.cjs')

async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fatio-radar-cards-'))
  const store = new Store(path.join(dir, 'studio.sqlite'))
  let app
  try {
    new Library(store)
    const radar = new TopicRadar(store)
    const image = 'data:image/png;base64,' + (await fs.readFile(path.join(__dirname, '../ui/fatio.png'))).toString('base64')
    store.db.prepare('INSERT INTO pictures VALUES(?,?,?,?)').run('production-cover:p:1','test',image,1)
    for (const [i,status] of ['today','later','later','adopted','out','rejected'].entries()) {
      const id = radar.addCandidate({title:'选题 '+i, purpose:'grow',scores:{fit:88,hot:95,pain:73},
        quotes:[[i===1?'先跑通了初稿，如何一步步精修成可发布的作品？'.repeat(18):'问题原话',4]], why:['关系','证据'], form:'录屏', opportunity:i===2?null:{x:72,y:68,purpose:'grow',source:'ai',why:'有复现步骤',next:'录下对照',short:'选题'}, evidence:{profile:'p',video:i===4?'missing':'1',work:'原视频',by:'作者 · douyin',tier:'hot',mult:7.8,type:'干货型'}})
      store.db.prepare('UPDATE topic_candidates SET status=? WHERE id=?').run(status,id)
    }
    const env = {...process.env, FATIO_TEST_DATA:dir}
    delete env.ELECTRON_RUN_AS_NODE
    app = await _electron.launch(process.env.FATIO_INSTALLED_EXE ? {executablePath:process.env.FATIO_INSTALLED_EXE,args:[],env} : {args:[path.resolve(__dirname,'..')],env})
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror',e=>errors.push(e.message))
    await page.locator('#overview .desk-metrics').waitFor()
    await page.getByRole('button',{name:'创作',exact:true}).click()
    await page.locator('[data-nav=radar]').click()
    const list = page.locator('.rd-card-list'), cards = list.locator('.rd-card')
    const byTab = key=>page.locator('[data-rd=tab][data-tab="'+key+'"]').click()
    const inspected=page.locator('.fx-inspected')
    await inspected.waitFor()
    assert.equal(await page.locator('.rd-card-list .rd-card').count(),0)
    const field=page.locator('.fx-field'), before=await field.boundingBox()
    assert.ok(before.height>200,JSON.stringify(before))
    assert.equal(await page.locator('.fx-quads div').evaluateAll(els=>els.filter(el=>getComputedStyle(el).backgroundImage.includes('radial-gradient')).length),4)
    const currentId=await inspected.getAttribute('data-card')
    const advice=inspected.locator('[data-advice]'), shortlist=inspected.locator('[data-shortlist]')
    const pool=()=>JSON.parse(store.db.prepare('SELECT data FROM production_state WHERE id=1').get().data).topics.filter(t=>t.radar===currentId)
    const feedback=()=>store.db.prepare('SELECT count(*) AS n FROM topic_feedback').get().n
    await advice.click()
    await inspected.getByRole('button',{name:'已采纳建议',exact:true}).waitFor()
    assert.equal(JSON.parse(store.db.prepare('SELECT data FROM topic_candidates WHERE id=?').get(currentId).data).acceptedAdvice,'录下对照')
    await shortlist.click()
    await inspected.getByRole('button',{name:'已入选选题',exact:true}).waitFor()
    assert.equal(pool().length,1);assert.match(pool()[0].text,/录下对照/)
    assert.equal(feedback(),0)
    await page.locator('[data-rd=reload]').click()
    await inspected.getByRole('button',{name:'已入选选题',exact:true}).waitFor()
    assert.equal(await advice.getAttribute('aria-pressed'),'true')
    assert.deepEqual(await field.boundingBox(),before)
    await byTab('later')
    await page.locator('[data-pending]').click()
    assert.equal(await advice.isDisabled(),true)
    assert.equal(await shortlist.getAttribute('aria-pressed'),'false')
    await byTab('today')
    await shortlist.click()
    await inspected.getByRole('button',{name:'入选选题',exact:true}).waitFor()
    assert.equal(pool()[0].removed,true)
    await shortlist.click()
    await inspected.getByRole('button',{name:'已入选选题',exact:true}).waitFor()
    assert.equal(pool().length,1);assert.equal(pool()[0].removed,false)
    await advice.click()
    await inspected.getByRole('button',{name:'采纳建议',exact:true}).waitFor()
    await page.locator('[data-fold]').click()
    for (const [tab,count] of [['today',1],['later',2],['adopted',1],['out',2]]) {
      await byTab(tab)
      assert.equal(await cards.count(),count)
      const card = cards.filter({has:page.locator('.rd-poster img')}).first()
      const poster = card.locator('.rd-poster')
      await poster.locator('img').evaluate(el=>el.decode())
      const rect = await card.boundingBox(), photo=await poster.boundingBox(), heading=await card.locator('h3').boundingBox()
      const columnCount = await list.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length)
      assert.ok(rect.width <= (await list.boundingBox()).width / columnCount + 1)
      assert.ok(heading.x >= photo.x+photo.width-1)
      assert.ok((await card.locator('figcaption').boundingBox()).y >= photo.y+photo.height-1)
      if (count===2 && columnCount>=2) assert.equal((await cards.first().boundingBox()).y,(await cards.last().boundingBox()).y)
      await poster.click()
      assert.equal(await page.locator('#rd-cover-dialog img').getAttribute('src'),image)
      assert.equal(await page.locator('#rd-cover-dialog [data-rd=openwork]').getAttribute('data-video'),'1')
      await page.keyboard.press('Escape')
      await card.locator('[data-rd=why]').click()
      await card.locator('.rd-bd').waitFor()
      if(tab==='out') assert.equal(await list.locator('.rd-no-cover').count(),1)
    }
    await byTab('today')
    await cards.first().locator('[data-locate]').click()
    assert.ok(await field.isVisible())
    await page.locator('.fx-point').click()
    assert.equal(await inspected.getAttribute('data-card'),currentId)
    if(!await inspected.locator('.rd-bdsum').count())await inspected.locator('[data-rd=why]').click()
    await inspected.locator('.rd-bdsum').waitFor()
    await inspected.locator('[data-trial]').click()
    const trial=page.locator('#rd-opportunity-dialog')
    await trial.locator('[data-rd=agree]').click()
    await trial.locator('[data-dec=no]').click()
    await trial.locator('[data-rd=submit]').click()
    assert.match(await trial.innerText(),/试评结果/)
    await page.keyboard.press('Escape')
    await page.locator('[data-fold]').click()
    await cards.locator('[data-dec=later]').click()
    await cards.locator('[data-rd=agree]').click()
    await cards.locator('[data-rd=submit]').click()
    await cards.first().waitFor({state:'detached'})
    await byTab('later')
    assert.equal(await cards.count(),3)
    assert.equal(await page.locator('.fx-queue-item').count(),0)
    await cards.locator('[data-history]').click()
    assert.match(await trial.innerText(),/我的评分/)
    await page.keyboard.press('Escape')
    const session = await page.context().newCDPSession(page)
    for (const [width,columns] of [[850,1],[1080,2],[1280,2],[1920,3]]) {
      await session.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false})
      const layout = await cards.evaluateAll(nodes=>{
        const rect = el=>el.getBoundingClientRect()
        const main = document.querySelector('main'), area = rect(main)
        const grid = rect(nodes[0].parentElement), first = rect(nodes[0])
        const row = nodes.filter(el=>Math.abs(rect(el).top-first.top)<1)
        const next = nodes[row.length]
        return {
          columns:row.length,
          left:grid.left-area.left,
          right:area.left+main.clientWidth-grid.right,
          horizontalGap:row[1] && rect(row[1]).left-first.right,
          verticalGap:next && rect(next).top-first.bottom,
          bottoms:row.map(el=>rect(el).bottom),
          footers:row.map(el=>rect(el.querySelector('.rd-foot')).top),
          overflow:main.scrollWidth-main.clientWidth
        }
      })
      assert.equal(layout.columns,columns,JSON.stringify(layout))
      for(const gap of [layout.left,layout.right,layout.horizontalGap,layout.verticalGap]) {
        if(gap!==undefined) assert.ok(Math.abs(gap-8)<1,JSON.stringify(layout))
      }
      for(const edges of [layout.bottoms,layout.footers]) assert.ok(Math.max(...edges)-Math.min(...edges)<1)
      assert.equal(layout.overflow,0)
    }
    await session.send('Emulation.clearDeviceMetricsOverride')
    await byTab('log')
    assert.ok(await page.locator('#radar-root .rd-table').isVisible())
    assert.deepEqual(errors,[])
    console.log('PASS 象限点纹与固定布局、采纳持久化、可撤销入池与去重、原卡封面和人工评价流程')
  } finally {
    if(app){
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
      await app.close().catch(()=>{})
    }
    store.db.close()
    await fs.rm(dir,{recursive:true,force:true})
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
