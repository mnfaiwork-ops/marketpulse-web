const fs = require('fs')
const path = require('path')
const bcrypt = require('bcryptjs')
const { getPool, withTransaction } = require('./pool')
const brandSplit = require('./brandSplit')
const { seedDefaults } = require('./columnMappings')

const SEED_ACCOUNTS = [
  { name: 'Fai Ramadhan', username: 'mnfai',      password: 'EliteSinergi', role: 'Admin' },
  { name: 'Kiki',         username: 'kiki',       password: 'Sinergi1',     role: 'Staff' },
  { name: 'Aeni',         username: 'aeni',       password: 'Sinergi1',     role: 'Staff' },
  { name: 'Purchasing',   username: 'purchasing', password: 'Purchasing1',  role: 'Purchasing' },
]

async function initDb() {
  const pool = getPool()
  const ddl = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
  await pool.query(ddl)

  const split = await withTransaction(client => brandSplit.migrateCustomerIdentity(client))
  if (split) {
    console.log('Customers now keyed by (username, marketplace, brand):', split)
    await brandSplit.refreshDerived()
  }

  const { rows } = await pool.query('SELECT COUNT(*) AS c FROM users')
  if (rows[0].c === 0) {
    for (const acc of SEED_ACCOUNTS) {
      await pool.query(
        'INSERT INTO users (name, username, password_hash, role) VALUES ($1, $2, $3, $4) ON CONFLICT (username) DO NOTHING',
        [acc.name, acc.username, bcrypt.hashSync(acc.password, 12), acc.role]
      )
    }
  }

  await seedDefaults('Shopee')
  await seedDefaults('TikTokShop')
}

if (require.main === module) {
  initDb()
    .then(() => {
      console.log('MarketPulse PostgreSQL schema initialized.')
      process.exit(0)
    })
    .catch((err) => {
      console.error('Failed to initialize PostgreSQL schema:', err)
      process.exit(1)
    })
}

module.exports = { initDb, SEED_ACCOUNTS }
