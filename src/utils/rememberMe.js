// The "Ingat saya" token, kept in this computer's renderer storage. Only its
// hash is in the database (see db/users.js), so the two halves have to match.
// Storage can be unavailable or throw; a missing token just means logging in.
const KEY = 'mp_remember_token'

export function readRememberToken() {
  try { return window.localStorage.getItem(KEY) || '' } catch { return '' }
}

export function saveRememberToken(token) {
  try { window.localStorage.setItem(KEY, token) } catch { /* stays logged in for this run only */ }
}

export function clearRememberToken() {
  try { window.localStorage.removeItem(KEY) } catch { /* nothing to clear */ }
}
