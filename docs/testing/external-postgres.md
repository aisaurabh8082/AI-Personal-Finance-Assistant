# External PostgreSQL integration tests

Use an isolated database and a restricted role. The runner verifies `current_database()` and refuses the development database or the `postgres` role before migrations.

PowerShell:

```powershell
$env:TEST_DATABASE_MODE = 'external'
$env:TEST_DATABASE_URL = 'postgresql://auth_test:<password>@localhost:5432/ai_finance_assistant_test?schema=public'
npm.cmd --prefix backend test
```

External mode never launches `initdb` or `pg_ctl`. The default runner remains disposable for CI. Do not commit the password or set the URL to `ai_finance_assistant`.
