#!/usr/bin/env node
require('dotenv').config()
const { initDb } = require('../server/db/init')
const { closePool } = require('../server/db/pool')
const apiKeys = require('../server/db/apiKeys')

function usage() {
  console.log(`Usage:
  node scripts/manage-api-keys.js list
  node scripts/manage-api-keys.js create --name "Claude MCP" --scope read|admin|purchasing
  node scripts/manage-api-keys.js revoke <id>`)
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  if (!cmd || cmd === '-h' || cmd === '--help') {
    usage()
    return
  }

  await initDb()

  if (cmd === 'list') {
    const rows = await apiKeys.listKeys()
    if (!rows.length) {
      console.log('Belum ada API key.')
    } else {
      console.table(rows)
    }
    return
  }

  if (cmd === 'create') {
    let name = ''
    let scope = 'read'
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--name' && rest[i + 1]) name = rest[++i]
      else if (rest[i] === '--scope' && rest[i + 1]) scope = rest[++i]
    }
    const created = await apiKeys.createKey({ name, scope, createdBy: 'cli' })
    console.log('\nAPI Key berhasil dibuat (simpan sekarang, hanya tampil sekali):\n')
    console.log(`  ID     : ${created.id}`)
    console.log(`  Name   : ${created.name}`)
    console.log(`  Scope  : ${created.scope}`)
    console.log(`  Key    : ${created.key}\n`)
    return
  }

  if (cmd === 'revoke') {
    const id = Number(rest[0])
    if (!id) throw new Error('Berikan ID API key yang akan dicabut.')
    const revoked = await apiKeys.revokeKey(id)
    console.log('API Key dicabut:', revoked)
    return
  }

  usage()
  process.exitCode = 1
}

main()
  .catch((err) => {
    console.error('Error:', err.message)
    process.exitCode = 1
  })
  .finally(() => closePool())
