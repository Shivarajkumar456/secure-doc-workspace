# DataStride Analytics — Secure Document Workspace

A role- and permission-based document workspace built with **TypeScript, React, Express.js, and MongoDB**. All authorization decisions are enforced on the server.

---

## Demo Credentials

Four seeded accounts are created by `npm run seed` (and automatically in Docker):

| User | Role | Email | Password | Capabilities |
|---|---|---|---|---|
| **Alice** | `admin` | `alice@demo.com` | `password123` | Full oversight of all documents, trash, users, roles, groups, and audit logs. |
| **Bob** | `editor` | `bob@demo.com` | `password123` | Upload, manage, share (view-only), and delete own documents; edit shared docs if granted `edit`. |
| **Charlie** | `editor` | `charlie@demo.com` | `password123` | Same as Bob; used to verify user isolation. |
| **David** | `viewer` | `david@demo.com` | `password123` | View & download only documents shared with him (directly or via groups). Cannot create, edit, share, or delete. |

---

## Quick Start (Docker — Single Command)

From a clean checkout, start MongoDB, the CSV inspection microservice, the seeded Express API, and the React frontend:

```bash
docker compose up --build
```

- **Frontend:** http://localhost:3000
- **Backend API:** http://localhost:5000
- **CSV Service:** http://localhost:7000

> No secrets are baked into images. Override `JWT_SECRET` via `.env` (see `.env.example`).

---

## Local Development Setup (Without Docker)

### Prerequisites
- Node.js 20+
- MongoDB running locally (default: `mongodb://localhost:27017/docworkspace`)

### 1. Environment Configuration
Copy `.env.example` to `backend/.env` and adjust if needed:
```bash
cp backend/.env.example backend/.env
```

### 2. Backend
```bash
cd backend
npm install
npm run seed      # Seeds Alice, Bob, Charlie, David
npm run start     # Starts Express API on http://localhost:5000
```

### 3. CSV Inspection Microservice (Optional Extra)
```bash
cd csv-service
npm install
npm start         # Starts CSV analyzer on http://localhost:7000
```
*(If `csv-service` is stopped, the workspace continues working normally and shows "CSV analysis service is currently unavailable" when inspecting CSV files.)*

### 4. Frontend
```bash
cd frontend
npm install
npm run dev       # Starts Vite dev server on http://localhost:5173
```

---

## Running Automated Authorization Tests

Tests are written with **Vitest + Supertest** in `backend/src/tests/auth.test.ts` and cover:
- Every role (`admin`, `editor`, `viewer`) against every action
- ID-guessing attempts (`404` for unauthorized document IDs)
- Soft delete, shared-user trash metadata visibility, restore, and permanent delete
- Temporary share links (creation, streaming, expiry `410`, early revocation, token isolation)
- Immediate role changes (same JWT reflects new role on very next request)
- Group creation, sharing, and immediate revocation on member removal
- Concurrent version uploads without lost updates or orphan files

Run with a single command from `backend/`:
```bash
cd backend
npm test
```
*(Requires either `mongodb-memory-server` installed in `backend/node_modules` or `TEST_MONGODB_URI` / `MONGODB_URI` pointing to a running MongoDB instance.)*

---

## Assumptions

1. **Viewer share ceiling:** Even if an Admin attempts to grant `edit` access to a `viewer`, the API rejects it (`400`) AND `canEdit()` independently enforces `userRole === 'viewer' => false`.
2. **Trash visibility & restore:** Owners and Admins see trashed documents in the **Trash** tab and can restore or permanently delete them. Non-owner/non-admin users who had access see the trashed document's filename, `deletedBy`, and `deletedAt` in their main document list, with versions/content stripped.
3. **Version file type consistency:** Uploading a new version of an existing document must match the document's original `fileType` (`pdf`, `csv`, or `txt`).
4. **View-only temporary links:** Enforced via `Content-Disposition: inline`, `Cache-Control: no-store`, `#toolbar=0` on PDFs, `user-select: none` on text/CSV, and client-side live expiry polling. Determined users can still inspect browser memory/screenshots; this is an accepted browser trade-off documented in `ARCHITECTURE.md`.
5. **7-day auto-purge:** Handled by a startup + 24-hour interval job in `backend/src/index.ts`.

---

## Decision Notes

- **Optimistic locking with retry for concurrent uploads:** Rather than rejecting the second concurrent upload with `409 Conflict`, `POST /api/documents/upload` retries up to 5 times using `findOneAndUpdate({ _id, currentVersion })` so both simultaneous uploads succeed sequentially without losing either file or leaving unreferenced files on disk.
- **Role & group freshness on every request:** JWTs store only `userId` (no `role` claim). `authenticateJWT` fetches the user's current role from MongoDB on every request, and `getCombinedDocumentAccess` queries `Group` memberships live—guaranteeing immediate effect for role and group changes.
- **Populated-vs-raw ObjectId handling:** Added `extractId()` in `src/policies/permissions.ts` after noticing that `.populate('owner')` with `.lean()` turns `document.owner` into `{ _id, name, email }`, which would otherwise fail `.equals()` calls.
- **Multer CSV MIME handling:** Browsers on Windows often send `application/vnd.ms-excel` or `application/octet-stream` for `.csv` files; `fileHandler.ts` validates both file extension and MIME type so legitimate CSVs are not rejected.

---

## Known Limitations

- **Local disk storage:** Files are stored in `backend/uploads/` rather than S3/MinIO; running multiple backend replicas without shared storage would cause missing-file errors (see `ARCHITECTURE.md` §9).
- **Test runner dependency:** `mongodb-memory-server` was not pre-installed in `backend/node_modules` due to offline sandbox constraints during setup; either install it (`npm i -D mongodb-memory-server`) or pass `TEST_MONGODB_URI=mongodb://localhost:27017/docworkspace_test` when running `npm test`.
- **No login rate limiting:** Brute-force protection on `/api/auth/login` was omitted as out of scope for the demo.
