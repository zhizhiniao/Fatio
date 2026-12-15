// Background readers must use the same permission policy as visible account tabs.
// Install it before a page is loaded, even when no visible tab has been opened yet.
const guarded = new WeakSet()
function accountSession(session, partition) {
  const profile = session.fromPartition(partition)
  if (!guarded.has(profile)) {
    profile.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    profile.setPermissionCheckHandler(() => false)
    guarded.add(profile)
  }
  return profile
}
module.exports = { accountSession }
