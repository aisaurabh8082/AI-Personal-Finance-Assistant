require('./guard.cjs')
const { realpathSync } = require('node:fs')
const { Client } = require('pg')

async function verify() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })
  try {
    await client.connect()
    const { rows: [server] } = await client.query(`
      SELECT current_database() AS db, current_user AS role,
             current_setting('data_directory') AS directory, inet_server_addr() AS host
    `)
    const external = process.env.EXTERNAL_TEST_DATABASE === '1'
    if (server.db !== 'ai_finance_assistant_test' || server.role === 'postgres' ||
        (!external && (server.role !== 'auth_test' || server.host !== '127.0.0.1' || realpathSync(server.directory) !== realpathSync(process.argv[2]))) ||
        (external && !['127.0.0.1','::1'].includes(server.host))) {
      throw new Error('Unexpected database')
    }
    console.log(`Verified ${external ? 'external' : 'disposable'} PostgreSQL test database as restricted role.`)
  } finally {
    await client.end()
  }
}

verify().catch(() => {
  console.error('Test database verification failed. Refusing migrations and tests.')
  process.exitCode = 1
})
