const { contextBridge, ipcRenderer, webUtils } = require('electron')
const names = [
  'framework-pick','framework-organize','framework-outline',
  'radar-standard-validate','radar-position-review','radar-standard','radar-standard-save','radar-creators','radar-creator-seen','radar-track','radar-track-batch','radar-today','radar-covers','radar-candidates','radar-evaluate','radar-training','radar-advice','radar-pool-cards','radar-evidence','radar-use-prior','radar-opportunity','radar-feedback-for','radar-track-suggest','radar-funnel','radar-pains','radar-dig','radar-dig-paste','radar-generate','radar-std-suggest','radar-auto-run','radar-auto-state',
  'production-handoff','production-load','production-save','production-sources','production-extract','production-open-asset','production-ai','production-analysis','production-argument-review','production-settings','production-configure','production-profile','production-storage','production-receipts',
  'benchmark-play','benchmark-history','benchmark-list','benchmark-lookup','benchmark-pick-douyin','benchmark-add','benchmark-read','benchmark-sync-start','benchmark-save','benchmark-open','benchmark-remove',
  'ai-info','ai-save','ai-select','ai-remove','ai-models','ai-test','ai-cancel','ai-import-yimu','ai-import-file','ai-export-file',
  'content-review-list','content-review-open','content-review-for-work','content-review-save','content-review-rename','content-review-link','content-review-unlink','content-review-start','content-review-settings','content-review-settings-save','content-review-vault-bind','content-review-legacy','content-review-migrate','content-review-experience','content-review-run',
  'update-info', 'update-check', 'update-auto', 'update-skip', 'update-open',
  'account-tab',
  'account-tab-action',
  'snapshot',
  'x-flow-list','x-flow-create','x-flow-action',
  'notification-status','notification-save','notification-preview','notification-test',
  'login-health-status','login-health-start','login-health-cancel','login-health-startup-save',
  'source-list', 'source-bind', 'source-load', 'article-source-covers', 'frame-cover', 'author-assist', 'video-preflight',
  'postvela-open', 'postvela-action', 'postvela-draft',
  'nas-export-status', 'nas-export-bind', 'nas-export-run',
  'readonly-status','readonly-save','readonly-rotate','readonly-access','external-file','external-save','external-pull',
  'conversion-status','conversion-save','conversion-pull','conversion-report','conversion-link','conversion-export',
  'auto-sample-status', 'auto-sample-toggle',
  'cover-art', 'apply-pending-covers', 'creative-notes',
  'creative-save-notes',
  'creative-variant',
  'versions',
  'version-save',
  'version-restore',
  'account-meta',
  'insights',
  'same-age-review','same-age-export',
  'new-douyin',
  'new-creator',
  'lookup-work',
  'work-report',
  'sync-works',
  'reconcile-queue',
  'await-receipt',
  'undo-manual',
  'video-materials',
  'copy-video-copy',
  'sync-job-work',
  'work-history',
  'work-refresh',
  'history-import',
  'project-import',
  'project-files',
  'background-status', 'background-dismiss', 'work-sync-start', 'source-settings', 'source-link',
  'review-settings', 'review-vault-bind', 'review-open', 'review-link', 'review-save', 'review-file', 'review-analyze-start',
  'easel-import',
  'easel-export',
  'report-import',
  'pick-videos',
  'video-path',
  'save',
  'count',
  'add-account',
  'archive',
  'login',
  'queue',
  'publish-preview','publish-import','publish-export',
  'schedule-preview',
  'open-job',
  'pause-video', 'restart-video',
  'record',
  'cancel',
  'cancel-pending', 'reuse-article',
  'reschedule',
  'retry',
  'resolve-missing',
  'visit',
  'copy',
  'pick-images',
  'copy-image',
  'import',
  'closed'
]
const api = {}
const request=process.argv.includes('--fatio-local-snapshot')
  ? (name,...args)=>ipcRenderer.invoke('fatio-local-snapshot',name,...args)
  : (name,...args)=>ipcRenderer.invoke(name,...args)
api.frameworkDrop = async files => {
  const result = await request('framework-drop', files.map(file=>webUtils.getPathForFile(file)))
  if (!result.ok) throw Error(result.message)
  return result.value
}
api.onTabIdentity = (callback) =>
  ipcRenderer.on('account-tab-identity', (_e, id, label) => callback(id, label))
api.onTabError = (callback) =>
  ipcRenderer.on('account-tab-error', (_e, id, code) => callback(id, code))
api.dropVideos = async (files) => {
  const result = await request(
    'drop-videos',
    files.map((file) => webUtils.getPathForFile(file))
  )
  if (!result.ok) throw Error(result.message)
  return result.value
}
for (const name of names)
  api[name] = async (...args) => {
    const result = await request(name, ...args)
    if (!result.ok) throw Error(result.message)
    return result.value
  }
api.onQueue = (callback) => ipcRenderer.on('queue-changed', () => callback())
api.onUpdate = callback => ipcRenderer.on('update-changed', (_event, info) => callback(info))
api.onClose = (callback) => ipcRenderer.on('flush-close', () => callback())
api.onWorks = (callback) => ipcRenderer.on('native-show-works', () => callback())
api.onBackground = callback => ipcRenderer.on('background-progress', () => callback())
api.onAnalysisProgress = callback => {
  ipcRenderer.on('production-analysis-progress', (_event,id,message,progress) => callback(id,message,progress))
}
api.onHealth = callback => ipcRenderer.on('login-health-progress', () => callback())
api.onJob = (callback) => ipcRenderer.on('native-job', (_, id) => callback(id))
contextBridge.exposeInMainWorld('studio', api)
