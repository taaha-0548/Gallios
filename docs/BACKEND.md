# Gallios AI � Backend Engineering Documentation

## 1. Project Overview

Gallios is an **Open Finance Proof-of-Concept (PoC)** that simulates a Data Provider Stubbing Layer. It mimics 28 real-world Pakistani financial and utility data providers, each running as an isolated NestJS microservice backed by its own PostgreSQL database. All services expose a single unified, standardized API endpoint for data export.

---

## 2. Technology Stack

| Layer | Technology | Version |
|---|---|---|
| Runtime | Node.js | 20 (LTS) |
| Framework | NestJS | ^10.4.0 |
| Language | TypeScript | ^5.5.0 |
| ORM | TypeORM | ^0.3.20 |
| Database | PostgreSQL | 16-alpine |
| Containerization | Docker + Docker Compose | Latest |
| Rate Limiting | @nestjs/throttler | ^6.5.0 |
| HTTP Server | Express (via @nestjs/platform-express) | ^10.4.0 |

---

## 3. Monorepo Architecture

The project is a **NestJS Monorepo** managed by the NestJS CLI. All 8 service codebases live inside a single repository and share a common library.

`
gallios-ai/
+-- apps/
|   +-- bank-service/
|   +-- bureau-service/
|   +-- ecommerce-service/
|   +-- fbr-service/
|   +-- investment-service/
|   +-- telco-service/
|   +-- utility-service/
|   +-- wallet-service/
+-- libs/
|   +-- provider-common/     <- Shared library (DatabaseModule, ApiKeyGuard, ExportController, entities)
+-- infra/docker/
|   +-- provider.Dockerfile
|   +-- docker-compose.providers.yml   <- Postgres + 28 provider containers
|   +-- docker-compose.yml             <- platform-core, connector-stubs, redis
+-- nest-cli.json            <- NestJS Monorepo configuration
`

### Shared library (`libs/provider-common`)

Shared across all eight domain apps: **DatabaseModule**, **ApiKeyGuard**, **ExportController**, entities per [DATABASE.md](./DATABASE.md), **`bootstrapProviderApp`** / Swagger helpers.

---

## 4. Docker Infrastructure

### 4.1 The Dockerfile (Multi-Stage Build)

A single **`infra/docker/provider.Dockerfile`** builds all eight service images (`APP_NAME` build arg). Compose uses **eight tagged images** (`gallio-providers/bank-service:latest`, …) shared by 28 services — see [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md).

**Stage 1 - Builder:**
- Base image: node:20-alpine
- Copies package.json, nest-cli.json, tsconfig.json, shared libs, and only the targeted apps source code.
- Runs npm ci --ignore-scripts for a clean, reproducible install.
- Compiles TypeScript via npx nest build APP_NAME.

**Stage 2 - Runner:**
- Base image: node:20-alpine (fresh, no dev tools)
- Copies only the compiled dist/ output and node_modules/ from the builder.
- Exposes port 3000 internally.
- Entrypoint: node dist/apps/APP_NAME/src/main.js

### 4.2 Docker Images

| Image Name | Built From | Used By |
|---|---|---|
| bank-service:latest | apps/bank-service | bank001 - bank005 |
| bureau-service:latest | apps/bureau-service | cb001 |
| wallet-service:latest | apps/wallet-service | wal001 - wal004 |
| utility-service:latest | apps/utility-service | utl001 - utl005 |
| fbr-service:latest | apps/fbr-service | fbr001 |
| telco-service:latest | apps/telco-service | tel001 - tel004 |
| investment-service:latest | apps/investment-service | inv001 - inv005 |
| ecommerce-service:latest | apps/ecommerce-service | eco001 - eco003 |

> **Key design principle:** One image, many containers. bank-service:latest is built once and run as 5 separate containers (HBL, Meezan, UBL, MCB, Alfalah), each differentiated purely by environment variables.

### 4.3 Docker Volumes

| Volume Name | Purpose |
|---|---|
| pgdata | Persistent storage for the PostgreSQL instance. All 28 databases live here. Survives container restarts. |

### 4.4 Docker Network

All containers run on Docker Composes default bridge network. Several bank containers are registered with DNS aliases on this network, allowing other containers to reach them by a human-readable hostname.

| Container | DNS Alias |
|---|---|
| bank001-server | hbl |
| bank002-server | meezan |
| bank003-server | ubl |
| bank004-server | mcb |
| bank005-server | alfalah |

### 4.5 Compose Profiles

Docker Compose profiles allow you to start subsets of services instead of all 28 at once.

| Profile | Services Included |
|---|---|
| all | All 28 data provider containers |
| bank | bank001 - bank005 |
| bureau | cb001 |
| wallet | wal001 - wal004 |
| utility | utl001 - utl005 |
| fbr | fbr001 |
| telco | tel001 - tel004 |
| investment | inv001 - inv005 |
| ecommerce | eco001 - eco003 |

**Commands:**
`
# Start all 28 providers (from repo root)
pnpm providers:up
# or full stack
pnpm stack:up

# Start only bank servers
docker compose --profile bank up -d

# Rebuild and restart specific containers (no DB recreation)
docker compose up -d --build bank001-server utl001-server
`

---

## 5. Container-to-Entity Mapping (All 28 Providers)

### 5.1 Commercial Bank (5 containers, Image: bank-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-bank001-server-1 | BANK001 | HBL | 3001 | bank001_db |
| gallio-providers-bank002-server-1 | BANK002 | Meezan Bank | 3002 | bank002_db |
| gallio-providers-bank003-server-1 | BANK003 | UBL | 3003 | bank003_db |
| gallio-providers-bank004-server-1 | BANK004 | MCB | 3004 | bank004_db |
| gallio-providers-bank005-server-1 | BANK005 | Bank Alfalah | 3005 | bank005_db |

### 5.2 Credit Bureau (1 container, Image: bureau-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-cb001-server-1 | CB001 | National Credit Bureau | 3006 | cb001_db |

### 5.3 Digital Wallet (4 containers, Image: wallet-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-wal001-server-1 | WAL001 | JazzCash | 3007 | wal001_db |
| gallio-providers-wal002-server-1 | WAL002 | Easypaisa | 3008 | wal002_db |
| gallio-providers-wal003-server-1 | WAL003 | SadaPay | 3009 | wal003_db |
| gallio-providers-wal004-server-1 | WAL004 | NayaPay | 3010 | wal004_db |

### 5.4 Utility (5 containers, Image: utility-service:latest)

| Container Name | Provider ID | Provider Name | Service Type | Port | Database |
|---|---|---|---|---|---|
| gallio-providers-utl001-server-1 | UTL001 | K-Electric | Electricity | 3011 | utl001_db |
| gallio-providers-utl002-server-1 | UTL002 | SSGC | Gas | 3012 | utl002_db |
| gallio-providers-utl003-server-1 | UTL003 | PTCL | Internet | 3013 | utl003_db |
| gallio-providers-utl004-server-1 | UTL004 | StormFiber | Internet | 3014 | utl004_db |
| gallio-providers-utl005-server-1 | UTL005 | KWSC | Water | 3015 | utl005_db |

### 5.5 FBR (1 container, Image: fbr-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-fbr001-server-1 | FBR001 | Federal Board of Revenue | 3016 | fbr001_db |

### 5.6 Telco (4 containers, Image: telco-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-tel001-server-1 | TEL001 | Jazz | 3017 | tel001_db |
| gallio-providers-tel002-server-1 | TEL002 | Zong | 3018 | tel002_db |
| gallio-providers-tel003-server-1 | TEL003 | Telenor | 3019 | tel003_db |
| gallio-providers-tel004-server-1 | TEL004 | Ufone | 3020 | tel004_db |

### 5.7 Investment (5 containers, Image: investment-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-inv001-server-1 | INV001 | AKD Securities | 3021 | inv001_db |
| gallio-providers-inv002-server-1 | INV002 | Arif Habib Limited | 3022 | inv002_db |
| gallio-providers-inv003-server-1 | INV003 | JS Global | 3023 | inv003_db |
| gallio-providers-inv004-server-1 | INV004 | UBL Funds | 3024 | inv004_db |
| gallio-providers-inv005-server-1 | INV005 | Al Meezan Investments | 3025 | inv005_db |

### 5.8 E-Commerce (3 containers, Image: ecommerce-service:latest)

| Container Name | Provider ID | Provider Name | Port | Database |
|---|---|---|---|---|
| gallio-providers-eco001-server-1 | ECO001 | Daraz | 3026 | eco001_db |
| gallio-providers-eco002-server-1 | ECO002 | Shopify | 3027 | eco002_db |
| gallio-providers-eco003-server-1 | ECO003 | Foodpanda | 3028 | eco003_db |

---

## 6. NestJS Microservice Architecture

Every one of the 8 service codebases follows a strict, identical internal architecture.

`
apps/<service-name>/src/
+-- main.ts                  <- Bootstrap: creates NestJS app, loads config, listens on port
+-- app.module.ts            <- Root module: wires ThrottlerModule, DatabaseModule, ExportModule
+-- auth/
|   +-- api-key.guard.ts     <- ApiKeyGuard implementation
+-- export/
    +-- export.module.ts     <- Declares ExportController and ExportService
    +-- export.controller.ts <- POST /api/export - applies ApiKeyGuard, delegates to service
    +-- export.service.ts    <- Core business logic: QueryBuilder, data assembly
    +-- dto/
        +-- export-query.dto.ts <- Input shape for the request body
`

### Request Lifecycle

`
Client Request
     |
     v
ThrottlerGuard (Global)   <- Rate limit check (10 req / 60 sec per IP)
     |
     v
ApiKeyGuard (Per-route)   <- x-api-key header validation
     |
     v
ExportController          <- POST /api/export, deserializes body into ExportQueryDto
     |
     v
ExportService             <- TypeORM QueryBuilder assembles the SQL query
     |
     v
PostgreSQL Database       <- Executes query against provider-specific DB
     |
     v
JSON Response             <- 201 Created (data), 401, 404, 400, or 429
`

---

## 7. Security

### 7.1 Authentication - ApiKeyGuard

Every POST /api/export route is decorated with @UseGuards(ApiKeyGuard). The guard:
1. Reads the x-api-key header from the incoming HTTP request.
2. Reads the expected key from the API_KEY environment variable (configured per-container in docker-compose.yml).
3. If no API_KEY is configured on the server, it **denies all access** with 401 Unauthorized (fail-secure by default).
4. If the header value matches the expected key, access is granted. Otherwise, 401 Unauthorized.

Each of the 28 providers is configured with a distinct API_KEY in docker-compose.yml.

### 7.2 Rate Limiting - ThrottlerGuard

ThrottlerGuard is registered as a **global guard** in the AppModule of every service, meaning it applies to every route automatically.

| Setting | Value |
|---|---|
| Window (ttl) | 60,000 ms (60 seconds) |
| Max Requests per Window | 10 |
| Scope | Per IP address |
| HTTP Response on Exceeded | 429 Too Many Requests |

This configuration is identical across all 8 service codebases.

---

## 8. Database Configuration (TypeORM)

The shared DatabaseModule from libs/common configures TypeORM for each microservice using environment variables. **Schema synchronization is enabled (synchronize: true)**, meaning TypeORM automatically creates and aligns database tables with entity class definitions on startup. This is appropriate for development/PoC environments.

| TypeORM Setting | Value | Source |
|---|---|---|
| type | postgres | Hardcoded |
| host | DB_HOST env var | docker-compose.yml |
| port | DB_PORT env var | docker-compose.yml (default: 5432) |
| username | DB_USER env var | .env or default postgres |
| password | DB_PASSWORD env var | .env or default postgres |
| database | DB_NAME env var | docker-compose.yml (unique per container) |
| synchronize | true | Hardcoded |
| logging | false | Hardcoded |

---

## 9. Environment Variables (Per Container)

| Variable | Description | Example |
|---|---|---|
| PROVIDER_ID | Unique provider code | BANK001, CB001, TEL003 |
| PROVIDER_NAME | Human-readable provider name | HBL, National Credit Bureau |
| PROVIDER_DOMAIN | Domain category | credit_bureau, commercial_bank |
| API_KEY | The API key this server expects on inbound requests |${API_KEY_HBL} |
| DB_HOST | Hostname of the PostgreSQL container | postgres |
| DB_PORT | PostgreSQL port | 5432 |
| DB_NAME | The specific database for this provider | bank001_db |
| DB_USER | PostgreSQL username | postgres |
| DB_PASSWORD | PostgreSQL password | postgres |
| SERVICE_TYPE | (Utility only) Type of utility | Electricity, Gas, Water |
| PORT | Internal NestJS listening port | 3000 (always) |

---

## 10. Database Bootstrapping

The shared PostgreSQL container is initialized by a shell script at init-databases.sh. This script is mounted into the containers /docker-entrypoint-initdb.d/ directory, which PostgreSQL runs automatically on first startup.

The script creates all **28 databases** in a single loop using idempotent CREATE DATABASE WHERE NOT EXISTS statements.

---

## 11. Key Engineering Decisions

| Decision | Rationale |
|---|---|
| Single Dockerfile, multiple images | DRY principle. One build pipeline for all 8 service types. |
| One image, many containers | Simulates N real-world providers running the same technology stack, differentiated by config (env vars). |
| synchronize: true in TypeORM | Auto-generates DB schema on startup - ideal for PoC/dev. Would be replaced by migrations in production. |
| ThrottlerGuard as a global guard | Ensures no endpoint can ever be exposed without rate limiting, even if new routes are added. |
| ApiKeyGuard per-route | Gives fine-grained control. In this PoC, it is applied to the single export route. |
| Fail-secure ApiKeyGuard | If API_KEY env var is not set, the server denies all requests instead of allowing them. |
| Shared libs/common | Prevents code duplication for cross-cutting concerns (DB connection, config loading). |

