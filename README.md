# MeshPay

### Offline payment network · Full-stack simulation

I built **MeshPay** to explore a practical systems question: how could a payment instruction move through nearby devices when the sender has no internet connection, then reach a backend once a bridge device reconnects?

The project combines a Spring Boot payment simulator, a virtual device mesh, and a responsive Next.js dashboard. It is designed to make the packet journey visible—from creation and encryption through relay, bridge sync, validation, and demo-ledger settlement.

<p>
  <img alt="Java 17" src="https://img.shields.io/badge/Java-17-ED8B00?logo=openjdk&logoColor=white">
  <img alt="Spring Boot 3.3.5" src="https://img.shields.io/badge/Spring_Boot-3.3.5-6DB33F?logo=springboot&logoColor=white">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white">
</p>

> **Important:** MeshPay is an educational simulation. It does not connect to UPI, NPCI, a bank, real Bluetooth devices, or real funds. It is not a payment service.

## Project highlights

| Experience | What I built |
|---|---|
| Payment composer | Create a simulated INR payment between seeded demo accounts |
| Encrypted packet | Package a payment instruction using hybrid encryption before placing it on the mesh |
| Virtual mesh | Inspect device availability and forward packets one hop per relay round |
| Bridge sync | Submit packets held by virtual bridge devices for backend ingestion |
| Transaction ledger | Follow created, relayed, synced, settled, and rejected states |
| Responsive dashboard | Explore account balances, searchable transaction history, filters, sorting, lifecycle details, and light/dark themes |

The dashboard uses locally served character avatars and refreshes backend state periodically. Its illustrative hero photo is loaded from Unsplash and requires an internet connection.

## How the payment journey works

1. **Create:** The demo sender builds a payment instruction and encrypts it.
2. **Relay:** Each gossip round moves packets between available neighboring virtual devices, subject to the packet's time-to-live.
3. **Sync:** A virtual bridge uploads packets it holds when the simulation is flushed.
4. **Validate:** The backend hashes the ciphertext, checks duplicate delivery, decrypts the instruction, and enforces a packet-freshness window.
5. **Settle:** Valid instructions update the demo ledger; invalid or unfulfillable instructions are recorded with a rejection outcome.

```mermaid
flowchart LR
    UI["Next.js dashboard"] --> API["Spring Boot REST API"]
    API --> SIM["Demo sender and mesh simulator"]
    SIM --> DEV["Virtual devices"]
    DEV --> BR["Bridge sync"]
    BR --> ING["Bridge ingestion"]
    ING --> CHECK["Idempotency, decryption, freshness checks"]
    CHECK --> SETTLE["Demo settlement service"]
    SETTLE --> DB[("PostgreSQL")]
    DB --> UI
```

## Engineering decisions

### Hybrid encryption

The demo uses RSA-2048 with OAEP-SHA256 to wrap an AES-256-GCM session key. The encrypted packet can be carried by virtual relay devices without exposing the payment instruction to the mesh simulation.

### Duplicate and replay handling

The backend hashes packet ciphertext and uses an in-memory idempotency cache to drop duplicate deliveries. Transaction records also have a unique packet-hash index. A freshness check rejects stale or substantially future-dated instructions.

### Observable lifecycle

Rather than showing only a final balance, the app exposes transaction states and timestamps so the delivery path can be inspected. Search, status filters, sorting, and expandable lifecycle details make the latest records easier to explore.

### Deliberately simulated networking

The mesh is a software model, not a Bluetooth or Wi-Fi Direct implementation. Keeping transport simulated lets the project focus on packet lifecycle, relaying, duplicate delivery, and deferred settlement.

## Technology

| Layer | Technologies |
|---|---|
| Backend | Java 17, Spring Boot 3.3.5, Spring Web, Spring Data JPA |
| Frontend | Next.js 16, React 19, TypeScript |
| Persistence | PostgreSQL for local application data; H2 for backend tests |
| Build and checks | Maven Wrapper, npm, ESLint |

## Run it locally

### Requirements

- JDK 17 or newer
- PostgreSQL
- Node.js 20.9 or newer and npm

### 1. Create the development database

Create a local role and database, using a password of your choice:

```sql
CREATE USER upimesh WITH PASSWORD 'replace-with-a-local-password';
CREATE DATABASE upimesh OWNER upimesh;
```

Configure Spring Boot's database connection in the terminal where you will run the backend.

**PowerShell**

```powershell
$env:SPRING_DATASOURCE_URL = "jdbc:postgresql://localhost:5432/upimesh"
$env:SPRING_DATASOURCE_USERNAME = "upimesh"
$env:SPRING_DATASOURCE_PASSWORD = "replace-with-a-local-password"
```

**macOS / Linux**

```bash
export SPRING_DATASOURCE_URL="jdbc:postgresql://localhost:5432/upimesh"
export SPRING_DATASOURCE_USERNAME="upimesh"
export SPRING_DATASOURCE_PASSWORD="replace-with-a-local-password"
```

The default PostgreSQL port is `5432`. If your local server listens on another port, for example `5433`, update the JDBC URL. Keep credentials out of source control.

### 2. Start the backend

Run this from the repository root:

```powershell
# Windows
.\mvnw.cmd spring-boot:run
```

```bash
# macOS / Linux
./mvnw spring-boot:run
```

The Spring Boot API and its server-rendered dashboard are available at [http://localhost:8080](http://localhost:8080).

### 3. Start the Next.js dashboard

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The frontend proxies `/api` requests to `http://localhost:8080`.

To point the frontend at a different backend, set `SPRING_API_URL` before starting Next.js:

```powershell
# PowerShell
$env:SPRING_API_URL = "http://localhost:8080"
npm run dev
```

```bash
# macOS / Linux
SPRING_API_URL="http://localhost:8080" npm run dev
```

### Run tests and frontend checks

From the repository root, run the backend tests:

```powershell
.\mvnw.cmd test
```

The backend test configuration uses H2, so the test suite does not require the local PostgreSQL database.

From `frontend`, run:

```bash
npm run lint
npm run build
```

## Deploy to Render and Vercel

The backend can run as a Render web service with a Render PostgreSQL database. The Next.js dashboard can be deployed separately to Vercel.

### 1. Create the Render PostgreSQL database

Create a PostgreSQL database in Render and note its internal hostname, port, database name, username, and password. Keep the database and backend web service in the same Render region so the backend can use the internal database connection.

### 2. Deploy the backend to Render

Create a Render web service from this repository and use the repository root as its root directory. Render can build the service from the included `Dockerfile`.

In the web service's **Environment** settings, add:

| Key | Value |
|---|---|
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://<internal-hostname>:<port>/<database-name>` |
| `SPRING_DATASOURCE_USERNAME` | The database username |
| `SPRING_DATASOURCE_PASSWORD` | The database password |

Use the hostname and port shown by Render. Do not copy the full `postgres://user:password@...` connection URL into `SPRING_DATASOURCE_URL`; use the JDBC URL format above and provide the credentials in their separate variables. Keep credentials in Render's environment settings, not in source control.

The Dockerfile uses Render's `PORT` environment variable when starting Spring Boot. After deployment, check the service logs for a successful application startup. You can verify the API responds by opening `https://<backend-host>/api/accounts`.

### 3. Deploy the frontend to Vercel

Import the same repository into Vercel and set the project **Root Directory** to `frontend`. In the Vercel project's environment variables, add:

| Key | Value |
|---|---|
| `SPRING_API_URL` | `https://<backend-host>` |

Use the deployed backend's HTTPS origin without a trailing slash. Set the variable for each Vercel environment you use (Production, Preview, or Development), then redeploy. The frontend's Next.js rewrites forward `/api/...` requests to this backend.

Open the deployed Vercel URL and check that accounts and transactions load. If API requests fail, verify `SPRING_API_URL` and review the Vercel build/runtime logs and Render service logs.

## API surface

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/server-key` | Return the demo server public key |
| `GET` | `/api/accounts` | List seeded demo accounts and balances |
| `GET` | `/api/transactions` | List the latest 20 transactions |
| `GET` | `/api/mesh/state` | Inspect virtual device availability and held packets |
| `POST` | `/api/demo/send` | Create and inject a simulated payment packet |
| `POST` | `/api/mesh/gossip` | Run one relay round |
| `POST` | `/api/mesh/devices/{deviceId}/availability?online=false` | Change a virtual device's availability |
| `POST` | `/api/mesh/flush` | Submit held bridge packets to ingestion |
| `POST` | `/api/mesh/reset` | Reset virtual mesh state and the in-memory idempotency cache |
| `POST` | `/api/bridge/ingest` | Ingest a packet in the local simulation |

`/api/bridge/ingest` has no bridge authentication or authorization. It is included to demonstrate the backend flow and must not be exposed as a real payment endpoint.

## Repository map

```text
.
├── frontend/
│   ├── public/avatars/               Local account character illustrations
│   ├── public/icons/                 Dashboard icons
│   └── src/app/                      Next.js dashboard and responsive styles
├── src/main/java/com/demo/upimesh/
│   ├── controller/                   REST and dashboard endpoints
│   ├── crypto/                       Hybrid encryption and key handling
│   ├── service/                      Mesh, ingestion, lifecycle, and settlement
│   └── model/                        Packets, instructions, accounts, transactions
├── src/main/resources/               Spring configuration and Thymeleaf views
├── src/test/java/                    Backend tests
├── pom.xml
└── mvnw.cmd
```

## What this project does not claim

I built MeshPay as a demonstrable prototype, not a production payment rail. The following would need to be designed and implemented before any real-world use:

- Real device-to-device transport and its platform permissions, reliability, and privacy model
- Authenticated bridge identities, API authorization, rate limiting, and operational monitoring
- Durable, shared idempotency across multiple backend instances
- Hardware-backed key management and a reviewed end-to-end cryptographic protocol
- A safe offline funds model that addresses double-spending and deferred-settlement risk
- Production database migrations, reconciliation, compliance, and incident-response processes

The in-memory idempotency cache is process-local, the demo key is generated for the application, and an offline packet is not proof that funds are reserved. A settlement can be rejected when it reaches the backend.

## If I take it further

My next steps would be to add automated browser-level coverage for the dashboard, formalize the packet protocol and its threat model, and replace the simulation boundaries with authenticated, durable components before considering any real transport or payment integration.

## Publishing and license

Before pushing, review staged files and confirm that no passwords, private keys, database dumps, or other secrets are included. The repository's `.gitignore` excludes common build outputs and local dependency folders, but it is still worth checking what will be committed.

There is currently no `LICENSE` file. Publicly publishing this repository does not grant permission to reuse its code or assets. Add a license only if you have the right to do so, and retain any third-party notices that apply.
