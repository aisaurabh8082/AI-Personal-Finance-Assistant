// Refuse direct runner invocation before importing the app or its dotenv config.
if (!/^postgresql:\/\/auth_test:[a-f0-9]{64}@127\.0\.0\.1:\d+\/ai_finance_assistant_test$/.test(process.env.DATABASE_URL)
    || process.env.JWT_ISSUER !== 'finance-test' || process.env.JWT_AUDIENCE !== 'finance-test-api'
    || !/^[a-f0-9]{64}$/.test(process.env.JWT_SECRET)) {
  throw new Error('Isolated test configuration required. Use the npm test scripts.')
}
