const { randomUUID } = require('node:crypto')

const {publicProfile,fromHandle} = require('./benchmark-platforms.cjs')

function profileLink(input, selected) {
  if (typeof input==='string' && !input.includes('://') && selected) input=fromHandle(selected,input.trim()) || input
  const url = typeof input === 'string' && input.length <= 3000 && URL.parse(input.trim())
  if (url && url.protocol === 'https:' && !url.username && !url.password && !url.port) {
    const dy = /^(?:www\.)?douyin\.com$/.test(url.hostname) && /^\/user\/([\w-]+)\/?$/.exec(url.pathname)
    if (dy) return { platform: 'douyin', uid: dy[1], url: 'https://www.douyin.com/user/' + dy[1] }
    const xhs = /^(?:www\.)?xiaohongshu\.com$/.test(url.hostname) && /^\/user\/profile\/([a-f\d]{24})\/?$/i.exec(url.pathname)
    if (xhs) {
      const uid = xhs[1].toLowerCase()
      const link = new URL('https://www.xiaohongshu.com/user/profile/' + uid)
      for (const key of ['xsec_token', 'xsec_source']) {
        if (url.searchParams.get(key)) link.searchParams.set(key, url.searchParams.get(key))
      }
      return { platform: 'xhs', uid, url: link.href }
    }
    const profile=publicProfile(url,selected==='other')
    if(profile)return profile
  }
  throw Error('请粘贴完整的博主主页地址。分享短链请先展开，未列出的网站可选「其他平台」。')
}

function videoLink(platform, id, token, uid) {
  if (platform==='youtube' && /^[\w-]{11}$/.test(id)) return 'https://www.youtube.com/watch?v='+id
  if (platform==='tiktok' && /^\d{8,24}$/.test(id) && /^[\w.]+$/.test(uid)) return 'https://www.tiktok.com/@'+uid+'/video/'+id
  if (platform === 'douyin' && /^\d{8,24}$/.test(id)) return 'https://www.douyin.com/video/' + id
  if (platform === 'xhs' && /^[a-f\d]{24}$/i.test(id)) {
    const u = new URL('https://www.xiaohongshu.com/explore/' + id)
    if (token) {
      u.searchParams.set('xsec_token', token)
      u.searchParams.set('xsec_source', 'pc_user')
    }
    return u.href
  }
  return null
}

function videoRow(target, item) {
  // Accept only this creator's published videos. Keep full captions for topic research.
  let id, author, title, description, token, name, published, likes
  if (target.platform === 'douyin') {
    if (!item?.video || item.images?.length || item.image_post_info) return null
    id = item.aweme_id
    author = item.author?.sec_uid
    name = item.author?.nickname
    title = item.item_title || item.desc
    description = item.desc
    published = item.create_time
    likes = item.statistics?.digg_count
  } else {
    const note = item?.noteCard || item?.note_card || item
    if (note?.type !== 'video') return null
    id = item.note_id || item.id
    author = note.user?.userId || note.user?.user_id
    name = note.user?.nickname || note.user?.nickName
    title = note.displayTitle || note.display_title || note.title
    description = note.desc
    const milliseconds=Number(note.time||note.publishTime||note.publish_time)
    published=milliseconds>=1e12?Math.floor(milliseconds/1000):milliseconds
    likes = note.interactInfo?.likedCount ?? note.interact_info?.liked_count
    token = item.xsecToken || item.xsec_token
  }
  const url = videoLink(target.platform, id, token)
  if (author !== target.uid || !url) return null
  const card = item.noteCard || item.note_card || item
  const interaction = card.interactInfo || card.interact_info || {}
  const count = value => /^\d{1,12}$/.test(value) ? Number(value) : null
  const cover = item.video?.cover?.url_list?.[0] || card.cover?.urlDefault || card.cover?.url_default
  const metadata = {
    comments:count(item.statistics?.comment_count ?? interaction.commentCount ?? interaction.comment_count),
    collects:count(item.statistics?.collect_count ?? interaction.collectedCount ?? interaction.collected_count),
    shares:count(item.statistics?.share_count ?? interaction.shareCount ?? interaction.share_count),
    followers:count(item.author?.follower_count), workCount:count(item.author?.aweme_count),
    bio:item.author?.signature || null, cover:/^https:\/\//.test(cover) ? cover : null,
    media:item.video?.play_addr?.url_list?.find(u=>/^https:\/\//.test(u)) || card.video?.media?.stream?.h264?.[0]?.masterUrl || null,
    tags:(description || '').match(/#[^\s#]+/gu) || []
  }
  return { id: String(id), url, metadata, name: String(name || '').slice(0,120),
    title: String(title || description || '无标题视频').slice(0,500),
    description: String(description || '').slice(0,10000),
    published: Number.isSafeInteger(published) && published > 0 && published < 1e10 ? published * 1000 : null,
    likes: /^\d{1,12}$/.test(likes) ? Number(likes) : null }
}

class Benchmarks {
  constructor(store) {
    this.store = store
    this.db = store.db
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS benchmark_profiles (
        id TEXT PRIMARY KEY, platform TEXT NOT NULL, uid TEXT NOT NULL, url TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '', checked INTEGER, UNIQUE(platform, uid));
      CREATE TABLE IF NOT EXISTS benchmark_videos (
        profile TEXT NOT NULL REFERENCES benchmark_profiles(id) ON DELETE CASCADE,
        id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, url TEXT NOT NULL,
        published INTEGER, likes INTEGER, saved INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(profile,id));
    `)
    for (const [table,columns] of Object.entries({benchmark_profiles:{relevance:"TEXT DEFAULT ''",tags:"TEXT DEFAULT ''",tracked:'INTEGER DEFAULT 1',priorityFollow:'INTEGER NOT NULL DEFAULT 0',error:"TEXT DEFAULT ''",attempt:'INTEGER',followers:'INTEGER',workCount:'INTEGER',bio:'TEXT',handle:'TEXT'},benchmark_videos:{metadata:"TEXT DEFAULT '{}'"}})) {
      const names=this.db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name)
      for(const [key,type] of Object.entries(columns)) if(!names.includes(key)) this.db.exec('ALTER TABLE '+table+' ADD COLUMN '+key+' '+type)
    }
  }
  add(input, selected) {
    // Some WeChat accounts publish an account ID without a shareable web profile.
    const idOnly=['wechat','channels'].includes(selected) && typeof input==='string' && /^[\p{L}\p{N}_@.-]{2,100}$/u.test(input.trim())
    const p = idOnly ? {platform:selected,uid:input.trim(),url:''} : profileLink(input, selected)
    return this.db.prepare(`INSERT INTO benchmark_profiles(id,platform,uid,url) VALUES(?,?,?,?)
      ON CONFLICT(platform,uid) DO UPDATE SET url=CASE WHEN benchmark_profiles.url='' OR instr(excluded.url,'?')>0 THEN excluded.url ELSE benchmark_profiles.url END
      RETURNING id`).get(randomUUID(), p.platform, p.uid, p.url).id
  }
  profile(id) {
    const p = this.db.prepare('SELECT * FROM benchmark_profiles WHERE id=?').get(id)
    if (!p) throw Error('找不到这个对标博主')
    return p
  }
  list() {
    return {
      profiles: this.db.prepare('SELECT * FROM benchmark_profiles ORDER BY rowid DESC').all(),
      videos: this.db.prepare('SELECT * FROM benchmark_videos ORDER BY published DESC,rowid DESC').all()
    }
  }
  merge(id, result) {
    return this.store.atomic(() => {
      this.profile(id)
      const insert = this.db.prepare(`INSERT INTO benchmark_videos(profile,id,title,description,url,published,likes) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(profile,id) DO UPDATE SET title=excluded.title,
        published=coalesce(excluded.published,benchmark_videos.published),likes=coalesce(excluded.likes,benchmark_videos.likes),
        description=CASE WHEN excluded.description='' THEN benchmark_videos.description ELSE excluded.description END,
        url=CASE WHEN instr(benchmark_videos.url,'?')>0 AND instr(excluded.url,'?')=0 THEN benchmark_videos.url ELSE excluded.url END`)
      const details=this.db.prepare('UPDATE benchmark_videos SET metadata=json_patch(metadata,?) WHERE profile=? AND id=?')
      const profile=this.db.prepare('UPDATE benchmark_profiles SET followers=coalesce(?,followers),workCount=coalesce(?,workCount),bio=coalesce(?,bio) WHERE id=?')
      for (const row of [...result.rows].reverse()) {
        insert.run(id,row.id,row.title,row.description,row.url,row.published,row.likes)
        if(row.metadata){
          const {followers,workCount,bio,...extra}=row.metadata
          details.run(JSON.stringify(Object.fromEntries(Object.entries(extra).filter(([,v])=>v!=null&&(!Array.isArray(v)||v.length)))),id,row.id)
          profile.run(followers??null,workCount??null,bio||null,id)
        }
      }
      if(result.profile?.handle)this.db.prepare('UPDATE benchmark_profiles SET handle=? WHERE id=?').run(String(result.profile.handle),id)
      if(result.profile)profile.run(result.profile.followers??null,result.profile.workCount??null,result.profile.bio||null,id)
      this.db.prepare("UPDATE benchmark_profiles SET checked=?,name=coalesce(nullif(?,''),name) WHERE id=?")
        .run(Date.now(),result.name || '',id)
      return result.rows.length
    })
  }
  save(id, video, saved) {
    if (typeof saved !== 'boolean' || !this.db.prepare('UPDATE benchmark_videos SET saved=? WHERE profile=? AND id=?').run(Number(saved),id,video).changes)
      throw Error('找不到这条对标视频')
  }
  remove(id) { this.db.prepare('DELETE FROM benchmark_profiles WHERE id=?').run(id) }
  workUrl(id, video) {
    const row = this.db.prepare('SELECT url FROM benchmark_videos WHERE profile=? AND id=?').get(id,video)
    const target = this.profile(id)
    const url = row && videoLink(target.platform, video, URL.parse(row.url)?.searchParams.get('xsec_token'),target.uid)
    if (!url) throw Error('找不到这条作品的原链接')
    return url
  }
}
module.exports = { Benchmarks, profileLink, videoRow, videoLink }
