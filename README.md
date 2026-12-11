# Evidence Ledger: a Hyperledger Fabric chain of custody system with role-based access control

A full-stack system for managing digital forensic evidence. Every registration, handover, piece of
analysis work and integrity check is written to a blockchain ledger, and every request is checked
against the user's role both in the API and inside the smart contract.

**Stack:** React (Vite) · Node.js + Express · MySQL · Hyperledger Fabric chaincode (JavaScript)

## How it fits together

```
React UI ──HTTP/JWT──► Express API ──► RBAC middleware (role → permissions)
                          │
                          ├──► MySQL: users, cases, evidence metadata, audit log, off-chain event mirror
                          ├──► Evidence vault on disk (files stored read-only, named by evidence ID)
                          └──► Ledger service
                                  ├─ LEDGER_MODE=fabric → Fabric Gateway → peers → CustodyContract chaincode
                                  └─ LEDGER_MODE=local  → same chaincode run against a hash-chained MySQL table
```

The ledger is the source of truth. MySQL holds searchable metadata and the evidence page flags any
drift between the two (hash, custodian or status).

### Two ledger modes

`local` (default) runs the real chaincode file (`chaincode/lib/custodyContract.js`) against a mock
Fabric stub backed by the `ledger_blocks` table. Each block stores the hash of the previous block, so
altering any past block breaks every later link; the Ledger page walks and verifies the whole chain.
Database triggers also block UPDATE and DELETE on that table. Use this mode for development and demos.

`fabric` connects to a real Hyperledger Fabric network through the Fabric Gateway SDK. Endorsement,
ordering and block validation are handled by Fabric.

## Roles and permissions

| Permission | Admin | Investigator | Analyst | Custodian | Auditor |
|---|:-:|:-:|:-:|:-:|:-:|
| View cases and evidence | ✓ | ✓ | ✓ | ✓ | ✓ |
| Open and update cases | ✓ | ✓ | | | |
| Register evidence | ✓ | ✓ | | | |
| Hand over custody* | ✓ | ✓ | ✓ | ✓ | |
| Log work on evidence* | ✓ | ✓ | ✓ | ✓ | |
| Change evidence status* | ✓ | ✓ | | ✓ | |
| Run integrity checks | ✓ | ✓ | ✓ | ✓ | ✓ |
| Download evidence files | ✓ | ✓ | ✓ | | |
| View ledger and access log | ✓ | | | | ✓ |
| Manage people and roles | ✓ | | | | |

\* Only the **current custodian** (or an admin) can do this for a given item. This rule is enforced inside
the chaincode, so it holds even if the API is bypassed.

Access control is enforced in three layers: the React UI hides what a role can't do, Express
middleware (`backend/src/config/permissions.js`) rejects requests, and the chaincode re-checks role
and custody on every write. Refused attempts are written to the access log.

## Prerequisites

- Node.js 18 or newer
- MySQL 8 (or MariaDB 10.6+)
- For Fabric mode only: Docker, and Hyperledger Fabric 2.5 samples and binaries

## Setup (local ledger mode)

```bash
# 1. Database
mysql -u root -p < database/schema.sql

# 2. Backend
cd backend
cp .env.example .env          # set DB_PASSWORD and a long random JWT_SECRET
npm install
npm run seed                  # creates one demo account per role
npm run dev                   # API on http://localhost:5000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                   # UI on http://localhost:5173
```

Demo accounts (password `Password@123` for all; change them before any real use):
`admin`, `investigator`, `analyst`, `custodian`, `auditor`.

## Running on Hyperledger Fabric

```bash
# Install Fabric samples, binaries and Docker images (once)
curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh
chmod +x install-fabric.sh && ./install-fabric.sh docker samples binary

# Start the test network (2 orgs, CouchDB, CAs) and deploy the chaincode
FABRIC_SAMPLES=~/fabric-samples ./fabric/deploy.sh
```

Then in `backend/.env` set `LEDGER_MODE=fabric` and point `FABRIC_CRYPTO_PATH` at the path the script
prints, and restart the API. The defaults for channel, chaincode name, peer endpoint and MSP match the
test network's Org1.

**About identities:** out of the box the API submits transactions as one Org1 user and passes the
signed-in person's ID and role as arguments; the chaincode checks those. For stronger guarantees,
enroll each person with the Fabric CA with a `role` attribute
(`fabric-ca-client register --id.attrs 'role=analyst:ecert'`) and give the gateway that person's
identity. The chaincode already reads the certificate's `role` attribute and rejects any request
where it disagrees with the claimed role.

## Typical workflow

1. An investigator opens a case and registers evidence. The file is fingerprinted with SHA-256 in the
   browser and again on the server; the server's fingerprint is sealed on the ledger.
2. The investigator hands the item to an analyst with a reason. The ledger records who, to whom, why and when.
3. The analyst logs each piece of work (imaging, keyword search, malware scan) and hands it back to a custodian.
4. Anyone with access can run an integrity check against the vault copy or a copy from their own disk.
   The comparison happens inside the chaincode, and the result is itself recorded.
5. An auditor or prosecutor reviews the full custody sequence and prints a custody report.

## API reference

| Method | Path | Permission |
|---|---|---|
| POST | `/api/auth/login` | none |
| GET | `/api/auth/me` | signed in |
| POST | `/api/auth/change-password` | signed in |
| GET | `/api/stats` | signed in |
| GET, POST | `/api/cases` | case.view, case.create |
| GET | `/api/cases/:id` | case.view |
| PATCH | `/api/cases/:id/status` | case.update |
| GET | `/api/evidence?q=&status=&type=&mine=1` | evidence.view |
| POST | `/api/evidence` (multipart: `file` + fields) | evidence.create |
| GET | `/api/evidence/:id` (record, on-chain state, history) | evidence.view |
| POST | `/api/evidence/:id/transfer` `{to_user_id, reason}` | evidence.transfer + custodian |
| POST | `/api/evidence/:id/actions` `{action, notes}` | evidence.action + custodian |
| POST | `/api/evidence/:id/status` `{status, notes}` | evidence.status + custodian |
| POST | `/api/evidence/:id/verify` (optional `file`) | evidence.verify |
| GET | `/api/evidence/:id/download` | evidence.download |
| GET | `/api/users/recipients` | evidence.transfer |
| GET, POST, PATCH | `/api/users` | users.manage |
| GET | `/api/audit` | audit.view |
| GET | `/api/ledger/blocks`, `/api/ledger/verify` | ledger.view |

## Chaincode functions (`CustodyContract`)

`RegisterEvidence`, `TransferCustody`, `RecordAction`, `UpdateStatus`, `RecordVerification`,
`ReadEvidence`, `GetEvidenceHistory` (uses `getHistoryForKey`), `GetEvidenceByCase` (CouchDB rich query),
`EvidenceExists`.

## Project layout

```
chaincode/            Fabric smart contract (JavaScript)
fabric/deploy.sh      Brings up the Fabric test network and deploys the chaincode
database/schema.sql   MySQL schema, including append-only triggers
backend/              Express API: auth, RBAC, ledger services, routes
frontend/             React UI (Vite)
```

## Before production

Change every demo password and the JWT secret, serve over HTTPS, move evidence storage to encrypted,
access-controlled storage (or WORM storage), enroll per-user Fabric identities as described above,
run more than one orderer and peer per org, and back up both MySQL and the evidence vault.
