'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {normalizeReview, reviewArguments} = require('../src/argument-review.cjs')

const lines = ['两位听众更喜欢保留停顿。', '所以停顿能提高完播率。']
const result = {
  claims: [{judgment:'停顿能提高完播率',source:{p:2,quote:lines[1]},
    evidence:[{p:1,quote:lines[0]}],gap:'偏好不能直接衡量完播率。',challenge:'两版实际完播率分别是多少？'}],
  priority:1,reason:'被观察的指标与结论使用的指标不同。'
}
test('keeps evidence attached to its own passage and rejects invented or misplaced quotes',()=>{
  assert.deepEqual(normalizeReview(result,lines),result)
  for(const ref of [{p:2,quote:lines[0]},{p:1,quote:'已有百万听众验证'}]){
    const value=structuredClone(result)
    value.claims[0].evidence=[ref]
    assert.throws(()=>normalizeReview(value,lines),/原文/)
  }
  const none={claims:[],priority:null,reason:'这段材料只演示了操作步骤。'}
  assert.deepEqual(normalizeReview(none,lines),none)
})
test('long transcript retains global paragraph numbers and evidence from different batches',async()=>{
  const long=Array(90).fill('这是一段过场。'.repeat(75))
  long[0]=lines[0];long[89]=lines[1]
  const expected=structuredClone(result)
  expected.claims[0].source.p=90
  let batches=0
  const reply=await reviewArguments(long,async(system,material)=>{
    if(system.includes('只输出 JSON')){
      assert.deepEqual(material,[{p:1,quote:lines[0]},{p:90,quote:lines[1]}])
      return {text:JSON.stringify(expected),model:'fixture'}
    }
    batches++
    return {text:JSON.stringify(material.filter(x=>[1,90].includes(x.p)).map(x=>({p:x.p,quote:x.text})))}
  },JSON.parse)
  assert.ok(batches>1)
  assert.deepEqual(reply,{...expected,model:'fixture'})
})

test('recovers from malformed JSON with validated line references and exact ASR wording',async()=>{
  const raw=['三位听众里两人喜欢停顿。\n这些版本都测试过。','所以它会提高完播率。']
  const answers=['坏 JSON','判断：停顿会提高完播率\n原话：P2L1\n证据：P1L1\n缺口：偏好不等于完播。\n反问：实际完播率呢？\n优先：1\n理由：没有测量声称改变的指标。']
  const value=await reviewArguments(raw,async()=>({text:answers.shift(),model:'fixture'}),JSON.parse)
  assert.equal(value.claims[0].source.quote,raw[1])
  assert.equal(value.claims[0].evidence[0].quote,'三位听众里两人喜欢停顿。')
})
test('keeps ASR fragments together while preserving original words',()=>{
  const {analysisPassages,decode}=require('../src/production.cjs')
  const raw=Array(60).fill('这是一句原话。').join('\r\n')
  const groups=analysisPassages(raw,true)
  assert.ok(groups.length<8)
  assert.equal(groups.join('\n'),raw.replaceAll('\r\n','\n'))
  assert.deepEqual(decode('结果如下\n{"passages":[]}\n已完成'),{passages:[]})
})
