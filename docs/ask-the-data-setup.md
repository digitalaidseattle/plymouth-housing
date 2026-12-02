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

## First run, step by step

**Before you start:** the app already runs for you locally (database, DAB and SWA set up from
[database-setup.md](database-setup.md), [DAB-setup.md](DAB-setup.md) and
[swa-setup.md](swa-setup.md)). Run every command from the repo root unless it says otherwise.

| # | Step | How often |
|---|---|---|
| 1 | Install Azure Functions Core Tools | Once per machine |
| 2 | Get a Gemini key | Once per person |
| 3 | Let SQL Server accept a password login over TCP | Once per machine, Windows SQL Express only |
| 4 | Install the `api` packages | Once per checkout |
| 5 | Create the read-only database login | Once per database |
| 6 | Fill in `.env` | Once per checkout |
| 7 | Start everything and ask a question | Every time |

### 1. Install Azure Functions Core Tools

This runs the Function on your machine.

```powershell
npm install -g azure-functions-core-tools@4
func --version
```

**Works when:** `func --version` prints `4.` followed by any numbers.

### 2. Get a Gemini key

1. Open [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and sign in with a
   Google account.
2. Click **Create API key** and copy it. The free tier is enough.

Prefer the project's key? Ask the team lead instead.

**Works when:** you have a key starting with `AIza` saved somewhere safe.

### 3. Let SQL Server accept a password login over TCP

**Skip this on macOS Docker or WSL**, they already allow it.

A fresh SQL Express install only allows Windows logins, and the Function needs a username and
password. Open PowerShell **as administrator** and run:

```powershell
# Prints your instance folder. If it is not MSSQL17.SQLEXPRESS, change $k below to match.
(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL').SQLEXPRESS

$k = "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\MSSQL17.SQLEXPRESS\MSSQLServer"
Set-ItemProperty $k -Name LoginMode -Value 2                        # allow SQL logins
Set-ItemProperty "$k\SuperSocketNetLib\Tcp" -Name Enabled -Value 1  # allow TCP
Get-ChildItem "$k\SuperSocketNetLib\Tcp" | ForEach-Object { Set-ItemProperty $_.PSPath -Name Enabled -Value 1 }
Set-ItemProperty "$k\SuperSocketNetLib\Tcp\IPAll" -Name TcpDynamicPorts -Value ''
Set-ItemProperty "$k\SuperSocketNetLib\Tcp\IPAll" -Name TcpPort -Value '1433'
Restart-Service 'MSSQL$SQLEXPRESS' -Force

Get-NetTCPConnection -LocalPort 1433 -State Listen
```

**Works when:** the last command prints a row with `1433` in it.
`Requested registry access is not allowed` means the window is not running as administrator.

### 4. Install the `api` packages

`api/` has its own packages. The normal `npm install` does not install them.

```powershell
npm install --prefix api
```

**Works when:** it ends without errors and `api/node_modules` exists.

### 5. Create the read-only database login

The Function connects as `analytics_reader`, which can read but never write, and can't see
volunteer PINs.

> **This wipes and rebuilds your local Inventory database**, then fills it with a year of fake
> checkouts. Never point it at staging or prod.

```powershell
$env:DATABASE_CONNECTION_STRING = 'Server=localhost\SQLEXPRESS;Database=Inventory;Persist Security Info=False;Integrated Security=SSPI;TrustServerCertificate=True;'
$env:ASK_DATA_PASSWORD = 'AskData-Local-ReadOn1yUser'
powershell -ExecutionPolicy Bypass -File .\database\bootstrap_db.ps1 -SeedDemoData -CreateAnalyticsUser

sqlcmd -S "localhost,1433" -U analytics_reader -P "$env:ASK_DATA_PASSWORD" -d Inventory -C -Q "SELECT COUNT(*) FROM Residents;"
```

**macOS Docker or WSL:** in `pwsh`, use your SQL login instead of the first line, and run the
script with `pwsh`:

```powershell
$env:DATABASE_CONNECTION_STRING = 'Server=localhost,1433;Database=Inventory;User Id=sa;Password=<your sa password>;TrustServerCertificate=True;'
$env:ASK_DATA_PASSWORD = 'AskData-Local-ReadOn1yUser'
pwsh -File ./database/bootstrap_db.ps1 -SeedDemoData -CreateAnalyticsUser

sqlcmd -S "localhost,1433" -U analytics_reader -P "$env:ASK_DATA_PASSWORD" -d Inventory -C -Q "SELECT COUNT(*) FROM Residents;"
```

**Works when:** the last command prints a number.
`Login failed for user 'analytics_reader'` means step 3 didn't take, or the password differs.

### 6. Fill in `.env`

1. In the repo root, copy `.env.example` to `.env` if you don't have one yet.
2. Make sure these two lines are in it. The second one is already in `.env.example`, and matches
   the step 5 password.

```
GEMINI_API_KEY=<your key from step 2>
DATABASE_CONNECTION_STRING_ASK_DATA=Server=localhost,1433;Database=Inventory;User Id=analytics_reader;Password=AskData-Local-ReadOn1yUser;TrustServerCertificate=True;
```

Keep `localhost,1433` with a comma. `localhost\SQLEXPRESS` does not work here.

**Works when:** both lines are in `.env` with no blank values.

### 7. Start everything and ask a question

Open three terminals in the repo root and start one command in each, in this order:

| Terminal | Command | Ready when it prints |
|---|---|---|
| 1 | `dab start -c ./dab/dab-config.json` | `Now listening on: http://localhost:5000` |
| 2 | `npm start --prefix api` | `askData: [POST] http://localhost:7071/api/ask-data` |
| 3 | `npx swa start` | `Azure Static Web Apps emulator started at http://localhost:4280` |

Then:

1. Open http://localhost:4280.
2. On the sign-in screen, type any name and put `admin` in the roles box.
3. Open **Analytics**, scroll to **Ask the Data**, and click a suggested question.

**Works when:** the card shows an answer. If it shows an error, see the table at the bottom.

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
- Keep **SCM Basic Auth Publishing Credentials** on (Function App > Configuration). The GitHub
  deploy signs in with it.
- If the Function App's `default` host key is reset, paste the new one into the Container App
  secret `services-function-key` and restart the revision, or every question fails.
- A new function in `api/` needs its own `location` block in `dab/nginx.conf`. Only
  `/api/ask-data` reaches the Function today.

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

On staging, check the `nginx` container's log first (Container App > Monitoring > Log stream).
It shows the status the Function returned. The Function's own logs are thin because
Application Insights is off.

## What keeps it safe

- `analytics_reader` can only `SELECT` and has no grant on `Users`, where volunteer PINs are
  stored. A query that got past the validator still could not write or read PINs.
- The Function checks the SWA `admin` role on every call, and allows 40 questions per hour per
  user.
- Only rows come back to the browser. The generated SQL is shown on the card on purpose.
