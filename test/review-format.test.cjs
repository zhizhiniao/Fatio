const test=require('node:test'),assert=require('node:assert/strict'),format=require('../ui/review-format.js')
test('legacy bold headings and numbered markdown split into four fields without markup in drafts',()=>{
 const raw='**事实观察**  \n抖音 11/19：45 次播放。\n\n## 二、可能原因（假设）\n1. **标题**过长。\n\n**下一次只改一件事**\n只调整标题。\n\n### 四、证据限制\n未提供图片。'
 const p=format.parse(raw),d=format.drafts(raw,'示例内容');assert.equal(p.observations,'抖音 11/19：45 次播放。');assert.match(p.reason,/标题/);assert.equal(d.reason,'1. 标题过长。');assert.equal(d.next,'只调整标题。');assert.equal(d.experience.boundary,'未提供图片。');assert.equal(d.experience.action,undefined);assert.equal(d.experience.result,undefined);assert.equal((format.render(raw).match(/data-review-section=/g)||[]).length,4)
})
test('JSON fields map to sections and draft experience only accepts advisory keys',()=>{
 const raw='```json\n'+JSON.stringify({observations:'抖音：45 次播放。',reason:'假设：标题过长。',next:'只改标题。',limits:'缺少正文。',experience:{title:'标题实验',reason:'待验证',boundary:'同账号',counterexample:'暂无对照',evidence:'抖音，11/19',action:'编造行动',result:'编造结果'}})+'\n```'
 const d=format.drafts(raw,'原名');assert.equal(d.experience.title,'标题实验');assert.equal(d.experience.evidence,'抖音，11/19');assert.equal(d.experience.action,undefined);assert.equal(d.experience.result,undefined);assert.equal(format.parse(raw).structured,true);assert.doesNotMatch(format.render(raw),/"observations":|```|编造行动/)
})
test('Markdown displays lists, emphasis, tables and code while HTML and unsafe links stay inert',()=>{
 const html=format.markdown('# 标题\n\n- **重点**\n- `代码`\n\n| 平台 | 播放 |\n| --- | --- |\n| 抖音 | 45 |\n\n[来源](https://example.com) [坏链接](javascript:alert)\n<img src=x onerror=alert(1)>\n<script>alert(1)</script>\n\n```js\n<b>代码</b>\n```')
 for(const part of ['<h3>标题</h3>','<ul>','<strong>重点</strong>','<table>','<td>45</td>','<code>代码</code>','href="https://example.com"','&lt;script&gt;','&lt;b&gt;代码&lt;/b&gt;'])assert(html.includes(part),part)
 assert.doesNotMatch(html,/<script|<img|href="javascript:/)
})
test('unstructured or malformed responses remain readable and are not filled into unrelated fields',()=>{
 for(const raw of ['普通分析文字','{"observations":','```json\n{bad}\n```']){const d=format.drafts(raw,'标题');assert.equal(d.reason,'');assert.equal(d.next,'');assert(format.render(raw))}
 assert.equal(format.render(''),'')
})
