'use strict'

// Optional per-workspace defaults for upgrades. Explicit bindings and saved settings take priority.
const fs = require('node:fs')
const path = require('node:path')
function readDefaults() {
  if (process.type !== 'browser' || process.env.FATIO_TEST_DATA || process.env.JASTUDIO_TEST_DATA) return {}
  const directory = require('./brand.cjs').dataDirectory(require('electron').app.getPath('appData'))
  const file = path.join(directory, 'fatio-local-defaults.json')
  try {
    if (!fs.existsSync(file) || fs.statSync(file).size > 2_000_000) return {}
    const { roots, position } = JSON.parse(fs.readFileSync(file, 'utf8'))
    const valid = typeof position?.name === 'string' && typeof position.bio === 'string' &&
      Array.isArray(position.series) && ['avatar','banner'].every(key =>
        typeof position[key] === 'string' && /^data:image\/webp;base64,[a-zA-Z0-9+/]+=*$/.test(position[key]))
    return { roots, position: valid ? position : undefined }
  } catch {
    return {}
  }
}
module.exports = readDefaults()
