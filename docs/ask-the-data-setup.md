# Ask the Data Setup

## What it is

The Ask the Data card on the Analytics page takes a plain English question, has Gemini write
one `SELECT`, runs it as a read-only SQL login, and shows the rows. It is an Azure Function in
[`api/`](../api/), the only part of the app that does not go through DAB.

| Where | Status |
|---|---|
| Local | Runs on :7071, setup below |
| Staging | Deployed, see [On staging](#on-staging) |
| Prod | Not set up. The card is hidden when `VITE_ENVIRONMENT` is `production` |

## Local setup

Do the normal setup first: [database-setup.md](database-setup.md),
[DAB-setup.md](DAB-setup.md), [swa-setup.md](swa-setup.md). Steps 1 to 3 are once per machine,
4 to 6 once per checkout.

### 1. Install Azure Functions Core Tools

```powershell
npm install -g azure-functions-core-tools@4
func --version   # expect 4.x
```

### 2. Get a Gemini API key

Create one at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). The free tier
is enough. Ask the team lead if you would rather use the project's key.

### 3. Turn on SQL logins and TCP

**Windows SQL Express only.** macOS Docker and WSL already have both.

The Function's Node driver needs a SQL username and password over TCP. A default SQL Express
install allows neither. Run in an **admin** PowerShell:

```powershell
# Confirm your instance folder name first (SQL Server 2025 Express is MSSQL17.SQLEXPRESS)
(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL').SQLEXPRESS

$k = "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\MSSQL17.SQLEXPRESS\MSSQLServer"
Set-ItemProperty $k -Name LoginMode -Value 2                        # allow SQL logins
Set-ItemProperty "$k\SuperSocketNetLib\Tcp" -Name Enabled -Value 1  # allow TCP
Get-ChildItem "$k\SuperSocketNetLib\Tcp" | ForEach-Object { Set-ItemProperty $_.PSPath -Name Enabled -Value 1 }
Set-ItemProperty "$k\SuperSocketNetLib\Tcp\IPAll" -Name TcpDynamicPorts -Value ''
Set-ItemProperty "$k\SuperSocketNetLib\Tcp\IPAll" -Name TcpPort -Value '1433'
Restart-Service 'MSSQL$SQLEXPRESS' -Force

Get-NetTCPConnection -LocalPort 1433 -State Listen   # should print a row
```

### 4. Install the api packages

`api/` is its own npm package. The root `npm install` does not touch it.

```powershell
npm install --prefix api
```

### 5. Create the read-only login

The card connects as `analytics_reader`, which can only `SELECT` and has no grant on `Users`.
You choose the password, and the same one goes in `.env` in step 6.

```powershell
$env:DATABASE_CONNECTION_STRING = 'Server=localhost\SQLEXPRESS;Database=Inventory;Persist Security Info=False;Integrated Security=SSPI;TrustServerCertificate=True;'
$env:ASK_DATA_PASSWORD = 'AskData-Local-ReadOn1yUser'
powershell -ExecutionPolicy Bypass -File .\database\bootstrap_db.ps1 -SeedDemoData -CreateAnalyticsUser
```

> This rebuilds the Inventory database from scratch. Never point it at staging or prod.

`-SeedDemoData` adds a year of fake checkouts, so questions have something to answer. Check
the login works:

```powershell
sqlcmd -S "localhost,1433" -U analytics_reader -P "$env:ASK_DATA_PASSWORD" -d Inventory -C -Q "SELECT COUNT(*) FROM Residents;"
```

### 6. Fill in `.env`

In the repo root. Copy [`.env.example`](../.env.example) if you have none.

```
GEMINI_API_KEY=<the key from step 2>
DATABASE_CONNECTION_STRING_ASK_DATA=Server=localhost,1433;Database=Inventory;User Id=analytics_reader;Password=AskData-Local-ReadOn1yUser;TrustServerCertificate=True;
```

- Use `localhost,1433` with a comma. The Node driver cannot resolve `localhost\SQLEXPRESS`.
- There is no fallback to `DATABASE_CONNECTION_STRING`, so generated queries never get
  write access.

## Run it

```powershell
dab start -c ./dab/dab-config.json
npm start --prefix api
npx swa start
```

The api terminal is ready when it prints `askData: [POST] http://localhost:7071/api/ask-data`.
Open http://localhost:4280, sign in with **admin** in the roles box, and ask a question on
Analytics.

## On staging

```
SWA site  ->  linked backend phimsdabstaging (Container App, ingress :8080)
                nginx :8080  -- /api/ask-data -->  Function App phims-services-staging
                             -- everything else -> DAB :5000
```

| Piece | Where | Set by |
|---|---|---|
| nginx sidecar | Container `nginx` in `phimsdabstaging`, config [`dab/nginx.conf`](../dab/nginx.conf) on the `config-staging` file share | Portal, once |
| Function host and key | nginx env vars `FUNCTION_HOST` and `FUNCTION_KEY` (from Container App secret `services-function-key`), filled into the config at startup | Portal, once |
| `GEMINI_API_KEY`, `DATABASE_CONNECTION_STRING_ASK_DATA` | Function App > Environment variables | Portal, once |
| `analytics_reader` | Contained user in `inventory-staging`, same grants as [`create_analytics_db_user.sql`](../database/create_analytics_db_user.sql) | Query editor, once |
| Code | `deploy_api_job` in [the staging workflow](../.github/workflows/azure-static-web-apps-staging.yml), on every push to `staging` | GitHub Actions |
| Deploy login | Repository secret `AZURE_FUNCTIONAPP_PUBLISH_PROFILE_STAGING` | GitHub, once |

- Only the site can reach the backend. Direct calls to `phimsdabstaging` get 401.
- To take nginx out, set the Container App's ingress target port back to `5000`.
- If the Function App's publish profile is reset, update the GitHub secret or deploys fail
  with 401.

## When it does not work

| Message on the card | Cause | Fix |
|---|---|---|
| Could not reach the assistant. | Nothing listening on :7071 | Start `npm start --prefix api` |
| Admins only. | Signed in without the `admin` role | Sign out at `/.auth/logout`, sign in with `admin` |
| Ask the data is not configured. | `GEMINI_API_KEY` or the connection string is missing | Step 6, or the Function App settings on staging |
| Please wait while the database is starting... | The database is paused, or it rejects the login | Wait. If it never ends, check the log for `Login failed for user 'analytics_reader'` |
| The assistant is busy. | Every Gemini model returned 429 or 503 | Wait and retry |
| Too many questions this hour. | Over 40 questions in an hour | Wait |
| Could not answer that one. | Anything else that failed server-side | Check the api terminal or Function logs |

## What keeps it safe

- `analytics_reader` can only `SELECT` and has no grant on `Users`, where volunteer PINs are
  stored. A query that got past the validator still could not write or read PINs.
- The Function checks the SWA `admin` role on every call, and allows 40 questions per hour per
  user.
- Only rows come back to the browser. The generated SQL is shown on the card on purpose.
