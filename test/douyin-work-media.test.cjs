'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {workMediaUrls} = require('../src/douyin-download.cjs')

const url = name => 'https://test.douyinvod.com/'+name
function item(allow) {
  return {aweme_id:'123456789',author:{sec_uid:'author'},video_control:{allow_download:allow},
    video:{download_addr:{url_list:[url('download')]},play_addr:{url_list:[url('standard')]},
      bit_rate:[{bit_rate:100,play_addr:{url_list:[url('standard')]}},
        {bit_rate:200,play_addr:{url_list:[url('hd'),'https://other.invalid/unrelated',url('backup')]}}]}}
}
const urls = work => workMediaUrls(work,{uid:'author'},'123456789')
test('public player media remains usable with or without the app download button',()=>{
  assert.deepEqual(urls(item(false)),['hd','backup','standard'].map(url))
  assert.deepEqual(urls(item(true)),['download','hd','backup','standard'].map(url))
})
test('rejects another work, another author, private media and protected tracks',()=>{
  assert.throws(()=>urls({...item(true),aweme_id:'999'}),/匹配/)
  assert.throws(()=>urls({...item(true),author:{sec_uid:'other'}}),/匹配/)
  assert.throws(()=>urls({...item(true),status:{private_status:1}}),/未公开/)
  const protectedWork=item(true)
  protectedWork.video.is_drm=1
  assert.throws(()=>urls(protectedWork),/受保护/)
})
