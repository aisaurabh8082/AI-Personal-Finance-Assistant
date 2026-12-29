import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const backend = fileURLToPath(new URL('../', import.meta.url))
const frontend = resolve(backend, '../frontend')
const testEnvPath = join(backend, '.env.test')
const localTestEnvPath = join(backend, '.env.test.local')
dotenv.config({ path: testEnvPath, override: false })
dotenv.config({ path: localTestEnvPath, override: false })
const bin = process.env.PG_BIN || (process.platform === 'win32'
  ? 'C:/Program Files/PostgreSQL/19/bin' : '')
const mode = process.argv[2] ?? 'api'
const external = process.env.TEST_DATABASE_MODE === 'external'
if (external && !process.env.TEST_DATABASE_URL) throw Error(`TEST_DATABASE_URL is required. Configure ${testEnvPath} or ${localTestEnvPath}.`)
const live=mode==='eval-live'
if(live && (process.env.CI || !process.argv.includes('--approve-paid-synthetic') || !process.env.EVAL_OPENAI_KEY))
  throw Error('Explicit non-CI live approval and dedicated credentials required')
const password = randomBytes(32).toString('hex')
const port = await new Promise((accept, reject) => {
  const socket = createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = socket.address()
    socket.close(() => accept(port))
  })
})

// Never derive any connection details from the app's .env or libpq defaults.
const env = { ...process.env }
for (const key of Object.keys(env)) {
  if (/^(PG|EVAL_OPENAI_|PRISMA_|DOTENV_|NODE_OPTIONS|DATABASE_URL|JWT_|VITE_|OPENAI_|AI_)/i.test(key)) delete env[key]
}
Object.assign(env, {
  BLOCK_OPENAI_NETWORK: '1',
  DATABASE_URL: 'postgresql://auth_test:' + password + '@127.0.0.1:' + port + '/ai_finance_assistant_test',
  JWT_SECRET: randomBytes(32).toString('hex'),
  JWT_ISSUER: 'finance-test', JWT_AUDIENCE: 'finance-test-api',
  PORT: '15000',
  NODE_ENV: ['e2e', 'demo'].includes(mode) ? 'test' : 'production',
  FRONTEND_ORIGIN: 'http://127.0.0.1:15173',
  VITE_API_BASE_URL: 'http://127.0.0.1:15000',
  DOTENV_CONFIG_PATH: join(backend, 'tests', '.env.disabled'),
})
if (external) {
  env.DATABASE_URL = process.env.TEST_DATABASE_URL
  env.EXTERNAL_TEST_DATABASE = '1'
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    env, cwd: backend, windowsHide: true, stdio: 'inherit', ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(command + ' failed')
}

const dir = external ? null : mkdtempSync(join(backend, 'node_modules', 'auth-pg-'))
if (external) console.log('Using externally managed PostgreSQL test database. No PostgreSQL process will be launched.')
const safeDir = dir ?? backend
const data = dir ? join(dir, 'data') : backend
const ctl = join(bin, 'pg_ctl')
let started = false
try {
  if (external) {
    run(process.execPath, ['tests/verify-database.cjs'])
  } else {
  const pw = join(dir, 'pw')
  writeFileSync(pw, password, { mode: 0o600 })
  run(join(bin, 'initdb'), ['-D', data, '-U', 'auth_test', '--auth=scram-sha-256',
    '--encoding=UTF8', '--locale=C', '--pwfile=' + pw], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  unlinkSync(pw)
  // All clients use loopback TCP. Avoid the runner's system socket directory
  // and Unix socket path length limits in deeply nested CI workspaces.
  const serverOptions = `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`
  const log = join(dir, 'server.log')
  try {
    run(ctl, ['-D', data, '-l', log, '-o', serverOptions, '-w', 'start'])
  } catch (error) {
    // Report known causes before cleanup without dumping paths or server logs.
    let output = ''
    try { output = readFileSync(log, 'utf8') } catch { /* pg_ctl may fail before creating the log */ }
    const causes = [
      'permission denied', 'address already in use', 'no space left on device',
      'could not create lock file', 'could not bind', 'could not create any TCP/IP sockets',
      'invalid value for parameter', 'unrecognized configuration parameter', 'out of memory',
    ].filter(message => output.toLowerCase().includes(message.toLowerCase()))
    console.error('Disposable PostgreSQL startup failed on port', port,
      causes.join(', ') || (output ? 'unclassified server error' : 'no server log available'))
    throw error
  }
  started = true
  run(join(bin, 'createdb'), ['-h', '127.0.0.1', '-p', String(port), '-U', 'auth_test',
    '-w', 'ai_finance_assistant_test'], { env: { ...env, PGPASSWORD: password } })
  }
  const node = process.execPath
  const prisma = 'node_modules/prisma/build/index.js'
  run(node, ['tests/verify-database.cjs', data])
  run(node, [prisma, 'migrate', 'deploy'])
  run(node, [prisma, 'generate'])
  if (mode === 'eval' || live) {
    const isolated={...env}
    if(live) Object.assign(isolated,{EVAL_SESSION:'approved',BLOCK_OPENAI_NETWORK:'0',OPENAI_API_KEY:process.env.EVAL_OPENAI_KEY})
    run(node,['--import','tsx','tests/evaluation/run.ts',mode],{env:isolated})
  } else if (mode === 'e2e' || mode === 'demo') {
    run(node, ['node_modules/typescript/bin/tsc'])
    // Bundle production React without passing test database or signing credentials to Vite.
    const clientEnv = { ...env, NODE_ENV: 'production' }
    delete clientEnv.DATABASE_URL
    delete clientEnv.JWT_SECRET
    run(node, ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'node_modules/auth-site'],
      { cwd: frontend, env: clientEnv })
    if (mode === 'demo') run(node, [resolve(backend, '../demo/record-demo.mjs'), ...process.argv.slice(3)], { cwd: frontend })
    else {
      run(node, ['node_modules/@playwright/test/cli.js','test','auth.spec.ts','transactions.spec.ts'],{cwd:frontend})
      run(node, ['node_modules/@playwright/test/cli.js','test','--config','playwright.insights.config.ts'],{cwd:frontend})
    }
  } else {
    const vitestCoverage = mode === 'coverage' ? ['--coverage', '--coverage.include=src/**/*.ts',
      '--coverage.exclude=src/generated/**', '--coverage.reporter=text', '--coverage.reporter=json-summary'] : []
    // The admission suite exercises shared application limits and circuit state.
    run(node, ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1', '--reporter=verbose', '--testTimeout=90000','tests/insights.test.ts'])
    // Bound simultaneous Prisma pools and Vitest forks on local PostgreSQL.
    run(node, ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=3', '--reporter=verbose', '--testTimeout=90000', ...vitestCoverage,
      'tests/evaluation.test.ts','tests/usage.test.ts', 'tests/chat-repository.test.ts', 'tests/chat-api.test.ts', 'tests/ai.test.ts', 'tests/ai-service.test.ts', 'tests/financial-context.test.ts', 'tests/financial-prompt.test.ts',
      'tests/structured.test.ts', 'tests/goal-api.test.ts', 'tests/contributions.test.ts',
      'tests/goals.test.ts', 'tests/validation.test.ts', 'tests/categories.test.ts', 'tests/transactions.test.ts', 'tests/budgets.test.ts', 'tests/budget-api.test.ts', 'tests/notifications.test.ts'])
    const coverage = mode === 'coverage' ? ['--experimental-test-coverage',
      '--test-coverage-include=src/**/*.ts', '--test-coverage-exclude=src/generated/**'] : []
    run(node, ['--import', 'tsx', '--test', ...coverage,
      'tests/auth.test.ts', 'tests/finance.test.ts', 'tests/dashboard.test.ts', 'tests/calculations.test.ts'])
  }
} finally {
  if (started && !external) run(ctl, ['-D', data, '-m', 'fast', '-w', 'stop'])
  // Only the directory returned by this invocation of mkdtemp can be removed.
  if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
