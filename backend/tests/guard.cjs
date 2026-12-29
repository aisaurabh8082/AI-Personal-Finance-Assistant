// Refuse direct runner invocation before importing the app or its dotenv config.
const disposable = /^postgresql:\/\/auth_test:[a-f0-9]{64}@127\.0\.0\.1:\d+\/ai_finance_assistant_test$/.test(process.env.DATABASE_URL)
let external = false
try {
  const url = new URL(process.env.DATABASE_URL ?? '')
  external = process.env.EXTERNAL_TEST_DATABASE === '1' && ['localhost','127.0.0.1'].includes(url.hostname)
    && url.port === '5432' && url.pathname === '/ai_finance_assistant_test' && Boolean(url.username) && Boolean(url.password)
} catch { external = false }
if ((!disposable && !external)
    || process.env.JWT_ISSUER !== 'finance-test' || process.env.JWT_AUDIENCE !== 'finance-test-api'
    || !/^[a-f0-9]{64}$/.test(process.env.JWT_SECRET)) {
  throw new Error('Isolated test configuration required. Use the npm test scripts.')
}
