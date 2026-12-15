'use strict'
const { _electron } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const expected = {
  operations: {home:'工作台',accounts:'账号',write:'发图文',video:'发视频',data:'数据',queue:'发布队列'},
  production: {benchmarks:'灵感',radarstd:'定位',radar:'选题雷达',shortlist:'选题池',concept:'文案构思',manuscript:'写文案'}
}
async function run() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fatio-navigation-'))
  const env = {...process.env, FATIO_TEST_DATA:dir, FATIO_TEST_AUTO_REVIEW:'0', FATIO_TEST_STARTUP_HEALTH:'0', FATIO_TEST_STARTUP_REFRESH:'0'}
  delete env.ELECTRON_RUN_AS_NODE
  delete env.JASTUDIO_TEST_DATA
  const executablePath = env.FATIO_INSTALLED_EXE
  const shots = env.FATIO_TEST_SHOTS
  const args = executablePath ? [] : [path.resolve(__dirname,'..')]
  args.push('--disable-background-timer-throttling','--disable-renderer-backgrounding')
  let app
  try {
    app = await _electron.launch({executablePath,args,env,timeout:20000})
    const page = await app.firstWindow()
    page.setDefaultTimeout(6500)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    assert.deepEqual(await app.evaluate(({app})=>[app.getPath('userData'),app.getVersion()]),[dir,require('../package.json').version])
    await page.waitForSelector('body[data-screen]')
    const seen = new Set()
    for (const [width,height,theme] of [[1350,860,'light'],[480,640,'dark']]) {
      await app.evaluate(({BrowserWindow},size)=>{
        const w = BrowserWindow.getAllWindows()[0]
        w.webContents.setBackgroundThrottling(false)
        w.setContentSize(...size)
      }, [width,height])
      await page.waitForFunction(n=>Math.abs(innerWidth-n)<=1,width)
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
      for (const [stage,items] of Object.entries(expected)) {
        await page.locator('[data-stage="'+stage+'"]').click()
        const nav = page.locator('[data-stage-nav="'+stage+'"]')
        await nav.waitFor({state:'visible'})
        assert.equal(await page.locator('[data-stage-nav]:visible').count(),1)
        const measure = await nav.locator('button').evaluateAll(buttons=>buttons.map(button=>{
          const svg = button.querySelector('svg.rail-icon'), label = button.querySelector('.rail-name')
          const s = svg.getBoundingClientRect(), l = label.getBoundingClientRect(), b = button.getBoundingClientRect()
          const box = svg.getBBox()
          const css = getComputedStyle(label)
          return {route:button.dataset.nav, text:label.textContent, art:svg.innerHTML,
            ok:svg.checkVisibility() && label.checkVisibility() && s.width>=19 && s.height>=19 &&
              box.width>12 && box.height>12 && css.clipPath==='none' && l.width>=label.textContent.length*10 &&
              l.height>=12 && s.bottom<=l.top+1 && l.left>=b.left-1 && l.right<=b.right+1 &&
              b.bottom<=innerHeight+1 && b.top>=-1 && getComputedStyle(svg).stroke!=='none',
            bounds:[s.width,l.width,l.height,b.width,b.bottom,innerHeight,css.clipPath]}
        }))
        assert.deepEqual(measure.map(m=>m.route),Object.keys(items))
        for (const {route,text,art,ok,bounds} of measure) {
          assert.equal(text,items[route])
          assert.ok(ok,route+' '+JSON.stringify(bounds))
          seen.add(art)
        }
        if (shots) {
          await fs.mkdir(shots,{recursive:true})
          await page.mouse.move(140,40)
          await page.waitForTimeout(210)
          await page.locator('aside.sidebar').screenshot({path:path.join(shots,theme+'-'+stage+'.png'),animations:'disabled',scale:'css',timeout:4500})
        }
        for (const route of Object.keys(items)) {
          await nav.locator('[data-nav="'+route+'"]').click()
          await page.locator('body[data-screen="'+route+'"] .sidebar [data-nav="'+route+'"][aria-current="page"]').waitFor()
        }
        if (stage==='operations') {
          const check = await page.evaluate(()=>{
            const badge = document.querySelector('#pending'), previous = badge.textContent
            badge.textContent='12'
            const visible = badge.checkVisibility() && badge.getBoundingClientRect().bottom<=badge.previousElementSibling.getBoundingClientRect().top+1
            badge.textContent=previous
            return visible
          })
          assert.ok(check,'Queue badge must not hide the label')
        }
        console.log(width,theme,stage,measure.map(m=>m.text).join(' / '))
      }
    }
    assert.equal(seen.size,12)
    assert.deepEqual(errors,[])
    console.log('navigation OK',require('../package.json').version,executablePath?'installed':'source')
  } finally {
    if (app) {
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(w=>w.destroy())).catch(()=>{})
      await app.close().catch(()=>{})
    }
    if (path.dirname(dir)===path.resolve(os.tmpdir()) && path.basename(dir).startsWith('fatio-navigation-'))
      await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
