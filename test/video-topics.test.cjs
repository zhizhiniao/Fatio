const test=require('node:test')
const assert=require('node:assert/strict')
const {normalizeTopics,bodyTopics,selectTopics}=require('../src/video-topics.cjs')
test('topic names are deduplicated without conflating prefix matches or case',()=>{
  assert.deepEqual(normalizeTopics(['#AI','＃AI','AI教程','AI','ai']),['AI','AI教程','ai'])
})
test('caption hashtags are extracted without treating URL fragments as topics',()=>{
  assert.deepEqual(bodyTopics('正文 #AI #AI教程，#创作。 https://example.com/#section'),['AI','AI教程','创作'])
})
test('empty topic requests do not touch the platform page',async()=>{
  assert.deepEqual((await selectTopics({platform:'douyin',expected:'正文'})).requested,[])
})
test('other platforms retain their existing posting path',async()=>{
  assert.deepEqual((await selectTopics({platform:'bilibili',expected:'正文 #AI'})).requested,[])
})
