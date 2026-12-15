const { randomUUID } = require('node:crypto')
class BackgroundTasks {
  constructor(changed = () => {}) { this.tasks = new Map(); this.changed = changed }
  list() { return [...this.tasks.values()].map(({ promise, ...row }) => row).reverse() }
  start(key, detail, run) {
    const old = [...this.tasks.values()].find(t => t.key === key && t.status === 'running')
    if (old) return old.id
    if ([...this.tasks.values()].filter(t => t.status === 'running').length >= 3) throw Error('已有3项后台操作，请等其中一项完成')
    for (const [id, t] of this.tasks) if (this.tasks.size >= 20 && t.status !== 'running') this.tasks.delete(id)
    const row = { id: randomUUID(), key, ...detail, status: 'running', message: '准备开始', startedAt: Date.now(), updatedAt: Date.now() }
    this.tasks.set(row.id, row)
    const update = (message, extra = {}) => { if (row.status !== 'running') return; Object.assign(row, extra, { message, updatedAt: Date.now() }); this.changed() }
    row.promise = Promise.resolve().then(() => run(update)).then(result => {
      Object.assign(row, { status: 'done', message: row.kind === 'review' ? 'AI复盘已保存在发条，待审阅' : result?.notice || '同步完成，已核对 ' + (result?.count ?? 0) + ' 条作品', result, updatedAt: Date.now() })
    }, error => { Object.assign(row, { status: 'failed', message: error.message, updatedAt: Date.now() }) }).finally(() => this.changed())
    this.changed(); return row.id
  }
  async runWhenAvailable(key,detail,run,eligible) {
    while(eligible()){
      const active=[...this.tasks.values()].filter(t=>t.status==='running')
      const shared=active.find(t=>t.key===key)
      if(shared){await shared.promise;return}
      if(active.length<3){
        const id=this.start(key,detail,run)
        await this.tasks.get(id).promise
        return
      }
      await Promise.race(active.map(t=>t.promise))
    }
  }
  dismiss(id) { const row = this.tasks.get(id); if (row?.status !== 'running') this.tasks.delete(id); this.changed() }
}
module.exports = { BackgroundTasks }
