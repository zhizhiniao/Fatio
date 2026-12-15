'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {ingest,groups,removeSourceNodes}=require('../ui/production/material-groups.js')
const {organize,compactOutline}=require('../src/framework-materials.cjs')
function doc(title,text=title,folderId='one'){return {id:crypto.randomUUID(),title,text,folderId,folderName:'拍摄准备'}}
test('same-work attachments share one summary across separate imports, including generic filenames',()=>{
  const form={}
  const items=[doc('01_逐字稿.md'),doc('02_框架结构.md'),doc('03_高光语句词语.md')]
  for(const d of items)ingest(form,[d])
  ingest(form,[doc('02_框架结构.md','修订的结构')])
  ingest(form,[doc('01_逐字稿.md','另一部作品','two'),doc('我的独立口播.txt')])
  const result=groups(form.materials)
  assert.equal(result.length,3)
  assert.equal(result[0].primary.text,'修订的结构')
  assert.equal(result[0].docs.length,4)
})
test('same source metadata groups the three exports, unrelated documents even when similarly named stay independent',()=>{
  const form={}
  ingest(form,['逐字稿','结构总结','高光摘录'].map((v,i)=>doc(v+i+'.md','原作标题：拍摄准备\n具体内容'+i)))
  ingest(form,[doc('开场.md','第一份'),doc('开场.md','第二份')])
  assert.equal(groups(form.materials).length,3)
  assert.equal(groups(form.materials)[0].primary.role,'summary')
  assert.equal(ingest(form,[doc('开场.md','第二份')]).length,0)
})
test('chunked AI organization covers all text, links verbatim evidence, and rejects a partial malformed result',async()=>{
  const pieces=[]
  const request=async({prompt})=>{
    const input=JSON.parse(prompt)
    if(Array.isArray(input))return {text:JSON.stringify({outline:[{title:'完整环节',summary:'覆盖全部材料',sections:input.map(v=>v.编号)}]})}
    const part=input.原文;pieces.push(part)
    return {model:'fixture',text:JSON.stringify({title:'作品',sections:[{title:'环节',points:[{title:'要点',text:'归纳',quote:part.includes('原话')?'原话':'不存在的摘录'}]}]})}
  }
  const text='甲'.repeat(17500)+'原话'
  const a=await organize({title:'材料',text},request,JSON.parse)
  assert.equal(pieces.join(''),text);assert.equal(a.sections.length,1)
  assert.deepEqual(a.sections[0].points.map(p=>p.quote),['','原话'])
  assert.equal(a.outline[0].title,'完整环节')
  await assert.rejects(organize({title:'材料',text:'原文'},async()=>({text:'{"sections":[]}'}),JSON.parse),/未返回资料框架/)
})
test('AI synthesizes legacy and long documents into at most five headings without dropping late sections',async()=>{
  const notes=Array.from({length:123},(_,i)=>({id:'s'+i,title:'片段'+i,points:[]}))
  const calls=[]
  const model=async({prompt})=>{
    const rows=JSON.parse(prompt);calls.push(rows.length)
    return {text:JSON.stringify({outline:[{title:'提炼',summary:'段意',sections:rows.map(r=>r.编号)}]})}
  }
  const outline=await compactOutline(notes,model,JSON.parse)
  assert.deepEqual(calls,[48,48,27,3]);assert.deepEqual(outline[0].sectionIds,notes.map(n=>n.id))
  await assert.rejects(compactOutline(notes.slice(0,7),async()=>({text:'{"outline":[{"title":"遗漏","sections":[1]}]}'}),JSON.parse),/未覆盖/)
})
test('deleting a source prunes adopted nodes and citations after reparenting, and preserves independent writing',()=>{
  const book={active:'a',edgeNotes:{'document>a':'旧','b>c':'保留'},nodes:[
    {id:'document',parent:null},{id:'a',parent:'document',importDoc:'A'},{id:'my',parent:'a',src:{ownId:'my'}},
    {id:'b',parent:'document',importDoc:'B'},{id:'c',parent:'b',src:{topicId:'B',citation:true}},
    {id:'aRef',parent:'my',src:{topicId:'A',citation:true}}
  ]}
  removeSourceNodes(book,'A')
  assert.deepEqual(book.nodes.map(n=>[n.id,n.parent]),[['document',null],['my','document'],['b','document'],['c','b']])
  assert.equal(book.active,'document');assert.deepEqual(book.edgeNotes,{'b>c':'保留'})
})
