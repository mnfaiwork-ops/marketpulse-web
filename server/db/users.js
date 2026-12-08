const bcrypt = require('bcryptjs')
const crypto = require('crypto')
const { query, queryOne, queryRows } = require('./pool')

const SAFE_COLS = 'id, name, username, role, created_at'
const REMEMBER_DAYS = 30
const SESSION_DAYS = 1

const sha256 = token => crypto.createHash('sha256').update(String(token)).digest('hex')

async function login(username, password, remember = false) {
  const user = await queryOne('SELECT * FROM users WHERE username = $1', [username])
  if (!user) return { ok: false, error: 'Username tidak ditemukan' }

  const match = bcrypt.compareSync(password, user.password_hash)
  if (!match) return { ok: false, error: 'Password salah' }

  const { password_hash: _, ...safe } = user
  const days = remember ? REMEMBER_DAYS : SESSION_DAYS
  const token = crypto.randomBytes(32).toString('hex')
  await query(
    `INSERT INTO remember_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2, to_char((NOW() AT TIME ZONE 'UTC') + ($3 || ' days')::interval, 'YYYY-MM-DD HH24:MI:SS'))`,
    [sha256(token), user.id, String(days)]
  )
  return { ok: true, user: safe, rememberToken: token }
}

async function resumeSession(token) {
  if (!token) return { ok: false }
  await query("DELETE FROM remember_tokens WHERE expires_at <= to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')")
  const user = await queryOne(
    `SELECT ${SAFE_COLS.split(', ').map(c => 'u.' + c).join(', ')}
     FROM remember_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1`,
    [sha256(token)]
  )
  return user ? { ok: true, user } : { ok: false }
}

async function forgetSession(token) {
  if (token) await query('DELETE FROM remember_tokens WHERE token_hash = $1', [sha256(token)])
  return { ok: true }
}

async function list() {
  return queryRows(`SELECT ${SAFE_COLS} FROM users ORDER BY created_at ASC`)
}

async function create(data) {
  const { name, username, password, role } = data
  const exists = await queryOne('SELECT id FROM users WHERE username = $1', [username])
  if (exists) return { error: `Username '${username}' sudah dipakai` }

  const hash = bcrypt.hashSync(password, 10)
  return queryOne(
    `INSERT INTO users (name, username, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING ${SAFE_COLS}`,
    [name, username, hash, role]
  )
}

async function update(id, data) {
  const { name, role, password } = data
  if (password) {
    const hash = bcrypt.hashSync(password, 10)
    await query('UPDATE users SET name = $1, role = $2, password_hash = $3 WHERE id = $4', [name, role, hash, id])
    await query('DELETE FROM remember_tokens WHERE user_id = $1', [id])
  } else {
    await query('UPDATE users SET name = $1, role = $2 WHERE id = $3', [name, role, id])
  }
  return queryOne(`SELECT ${SAFE_COLS} FROM users WHERE id = $1`, [id])
}

async function remove(id) {
  await query('DELETE FROM remember_tokens WHERE user_id = $1', [id])
  await query('DELETE FROM users WHERE id = $1', [id])
  return { ok: true }
}

module.exports = { login, resumeSession, forgetSession, list, create, update, remove }
