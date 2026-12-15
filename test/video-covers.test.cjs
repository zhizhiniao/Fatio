const test=require('node:test')
const assert=require('node:assert/strict')
const {submissionCovers}=require('../src/cover-profiles.cjs')
test('single-slot platforms ignore unsupported orientation preferences',()=>{
  const all={wide:'landscape',portrait:'legacy-portrait',card:'3x4',bili:'16x10'}
  assert.deepEqual(submissionCovers(all,'xhs','wide'),{portrait:'3x4'})
  assert.deepEqual(submissionCovers(all,'bilibili','portrait'),{wide:'16x10'})
})
test('platform-specific sizes take priority while legacy orientation aliases remain readable',()=>{
  const all={wide:'16x9',portrait:'legacy',feed:'4x3',card:'3x4',bili:'16x10'}
  assert.deepEqual(submissionCovers(all,'channels'),{wide:'4x3',portrait:'3x4'})
  assert.deepEqual(submissionCovers(all,'douyin'),{wide:'16x9',portrait:'3x4'})
  assert.deepEqual(submissionCovers({wide:'w',portrait:'p'},'xhs'),{portrait:'p'})
})
test('a single-slot platform does not receive all five generated formats',()=>{
  const all={wide:'w',portrait:'p',feed:'f',card:'c',bili:'b'}
  assert.deepEqual(submissionCovers(all,'kuaishou'),{portrait:'c'})
  assert.deepEqual(submissionCovers(all,'tiktok'),{portrait:'p'})
})
