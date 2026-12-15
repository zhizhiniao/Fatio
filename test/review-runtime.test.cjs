const test=require('node:test'),assert=require('node:assert/strict'),{parseCodexConfig}=require('../src/review-runtime.cjs')
test('review model information reads configured defaults and explicit default profile without exposing other configuration',()=>{
  assert.deepEqual(parseCodexConfig('model = "gpt-example"\nmodel_reasoning_effort = "xhigh"\nsecret = "do-not-expose"\n[other]\nmodel="unrelated"'),{model:'gpt-example',reasoning:'xhigh'})
  assert.deepEqual(parseCodexConfig('model="default"\nprofile="work"\n[profiles.other]\nmodel="wrong"\n[profiles.work]\nmodel="chosen"\nmodel_reasoning_effort="high"'),{model:'chosen',reasoning:'high'})
  assert.deepEqual(parseCodexConfig(''),{model:null,reasoning:null})
})
