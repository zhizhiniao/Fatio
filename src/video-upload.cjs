// Read-only upload observation, serialized into an identity-verified official page.
function uploadStatus(root) {
  if (root.matches?.('ytcp-uploads-dialog,ytcp-uploads-file-picker')) {
    const nodes = [...root.querySelectorAll('ytcp-video-upload-progress,ytcp-multi-progress-monitor')]
      .filter(n => n.getClientRects().length && !n.closest('[hidden],[aria-hidden=true]'))
    const labels = nodes.map(n => n.innerText || '').join('\n')
    const failure = labels.match(/(?:上传失败|处理失败|Upload failed|Processing failed)[^\n]*/i)
    if (failure) return {stage:'error',error:failure[0].slice(0,160)}
    const percent = Number(labels.match(/(\d+(?:\.\d+)?)\s*%/)?.[1])
    if (/正在上传|Uploading/i.test(labels)) return {stage:'uploading',percent:Number.isFinite(percent)&&percent>=0&&percent<=100?percent:null}
    if (/处理中|正在处理|Processing/i.test(labels) && !/处理完成|Processing complete/i.test(labels)) return {stage:'processing',percent:null}
    if (/上传完毕|上传完成|Upload complete|处理完成|Processing complete|检查完毕|Checks complete/i.test(labels)) return {stage:'complete',percent:100}
    return {stage:'unknown',percent:null}
  }
  const visible = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden' &&
    !n.closest('[hidden],[aria-hidden=true],[role=dialog],dialog,[contenteditable]:not([contenteditable=false]),textarea,input')
  const text = n => (n.innerText || n.textContent || '').trim()
  const alerts = [...root.querySelectorAll('[role=alert],.ant-message-error,[class*="upload-error"]')].filter(visible)
  const error = alerts.map(text).find(t => /上传失败|上传错误|转码失败|不支持|超限|upload failed|processing failed/i.test(t))
  if (error) return { stage: 'error', error: error.slice(0, 160) }
  const nodes = [...root.querySelectorAll('progress,[role=progressbar],[class*="upload-progress"],[class*="upload-status"],[class*="uploading"],[role=status],[aria-live]')].filter(visible)
  const leaves = [...root.querySelectorAll('span,p,button,div')].filter(n => !n.children.length && visible(n) && text(n).length < 120)
  const labels = [...nodes, ...leaves].map(text).join('\n')
  let percent = null
  for (const n of nodes) {
    let value = n.getAttribute('aria-valuenow')
    if (n.tagName === 'PROGRESS') value = n.max > 0 ? n.value / n.max * 100 : null
    else if (value == null) value = (text(n).match(/(\d+(?:\.\d+)?)\s*%/) || [])[1]
    if (value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100)
      percent = Math.max(percent ?? 0, Number(value))
  }
  if (/正在转码|转码中|视频处理中|正在处理视频|processing (?:video|hd|sd)/i.test(labels)) return { stage: 'processing', percent }
  if (/上传中|正在上传|取消上传|uploading/i.test(labels) || (percent !== null && percent < 100))
    return { stage: 'uploading', percent }
  if (/上传完成|上传成功|upload complete|processing complete/i.test(labels)) return { stage: 'complete', percent: 100 }
  if (percent === 100) return { stage: 'processing', percent: 100 }
  return { stage: 'unknown', percent: null }
}

class UploadWait {
  constructor(bytes = 0, options = {}) {
    this.stage = ''; this.since = 0; this.changed = 0; this.percent = -1; this.began = null
    this.options = options
    this.uploadLimit = Math.min(4 * 3600000, Math.max(15 * 60000, bytes / (128 * 1024) * 3000))
  }
  observe(stage, percent, now = Date.now()) {
    this.began ??= now
    if (stage !== this.stage) { this.stage = stage; this.since = now; this.changed = now; this.percent = -1 }
    if (Number.isFinite(percent) && percent > this.percent) { this.percent = percent; this.changed = now }
    const idle = stage === 'uploading' ? 5 * 60000 : stage === 'processing' ? 10 * 60000 : 120000
    const limit = stage === 'uploading' ? this.uploadLimit : stage === 'processing' ? 30 * 60000 : 120000
    return now - this.began >= 4 * 3600000 || now - this.changed >= (this.options.idleMs ?? idle) || now - this.since >= (this.options.limitMs ?? limit)
  }
}
function ensureTransfers(db) {
  db.exec('CREATE TABLE IF NOT EXISTS video_transfers(jobId TEXT PRIMARY KEY REFERENCES jobs(id),state TEXT NOT NULL)')
}
function transferState(db, id) {
  const row = db.prepare('SELECT state FROM video_transfers WHERE jobId=?').get(id)
  try { return row ? JSON.parse(row.state) : {} } catch { return { attempted: true } }
}
function saveTransfer(db, id, value) {
  const next = { ...transferState(db, id), ...value }
  db.prepare('INSERT INTO video_transfers VALUES(?,?) ON CONFLICT(jobId) DO UPDATE SET state=excluded.state').run(id, JSON.stringify(next))
}
function restoredTransfers(db) {
  return Object.fromEntries(db.prepare("SELECT t.jobId,t.state FROM video_transfers t JOIN jobs j ON j.id=t.jobId WHERE j.status='waiting'").all()
    .flatMap(row => {
      let state; try { state = JSON.parse(row.state) } catch { state = { attempted: true } }
      return state.attempted ? [[row.jobId, { phase: 'partial', stage: 'recovery', message: '上次已选入视频，请先核对平台，再继续或确认重选' }]] : []
    }))
}
module.exports = { uploadStatus, UploadWait, ensureTransfers, transferState, saveTransfer, restoredTransfers }
