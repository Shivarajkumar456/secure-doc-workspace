# Architecture Design — Secure Document Workspace

## 1. System Overview & Request Flow

```mermaid
flowchart LR
    Browser["Browser (React + Vite / Nginx)"] -->|"HTTPS / REST + JWT Bearer"| API["Express.js API Server"]
    API -->|"authenticateJWT (DB lookup)"| AuthMW["Auth & Role Middleware"]
    AuthMW -->|"authorizeRoles / policies/permissions.ts"| Policy["Central Policy Engine"]
    Policy -->|"Metadata, ACLs, Versions, Links, Audit"| Mongo[("MongoDB")]
    API -->|"UUID-keyed files"| Disk[("Local Disk /uploads")]
    API -.->|"Optional CSV inspection (graceful fallback)"| CSV["CSV Analysis Microservice (:7000)"]
```

**End-to-end request flow (e.g., downloading a document version):**
1. The React SPA sends `GET /api/documents/:id/download/:versionNumber` with `Authorization: Bearer <jwt>`.
2. `authenticateJWT` verifies the JWT signature and **queries MongoDB `User` by `userId`** to attach the user's *current* `role` and `email` to `req`.
3. The route handler fetches the `Document` from MongoDB and delegates authorization to `canView(userId, userRole, document)` in `src/policies/permissions.ts`.
4. If unauthorized or missing, the server returns `404 Document not found` (preventing document-existence enumeration).
5. If authorized, the server resolves the requested version's `storagePath` (a UUID-based filename), reads the file from local disk (`uploads/`), writes an `AuditLog` entry, sets `Content-Disposition: attachment` and the MIME `Content-Type`, and streams the bytes back to the browser.

---

## 2. Data Model & Query Performance

All structured state lives in MongoDB via Mongoose (`src/models/`), while binary file payloads live on disk keyed by UUID (`<uuid>.<ext>`) so filenames never collide or leak path-traversal vectors.

| Collection | Key Fields | Purpose |
|---|---|---|
| `users` | `name`, `email` (unique), `password` (bcrypt), `role` (`admin` \| `editor` \| `viewer`) | Identity and global role ceiling. |
| `documents` | `filename`, `owner`, `fileType` (`pdf` \| `csv` \| `txt`), `size`, `currentVersion`, `versions[]` (`versionNumber`, `storagePath`, `size`, `uploadedBy`, `uploadedAt`), `sharedWith[]` (`user` \| `group`, `access`), `deletedAt`, `deletedBy`, `purgeAt` | Document metadata, embedded version history, ACLs, and soft-delete lifecycle. |
| `groups` | `name` (unique), `members[]` (User ObjectIds) | Admin-managed user groups for bulk sharing. |
| `sharelinks` | `document`, `token` (256-bit hex, unique), `expiresAt`, `createdBy`, `label` | Temporary unauthenticated view-only links. |
| `auditlogs` | `actorId`, `actorEmail`, `action`, `resourceType`, `resourceId`, `meta`, `createdAt` | Admin-only activity trail. |

**Why this shape:** Embedding `versions[]` and `sharedWith[]` inside `Document` keeps every authorization check and version-history render to a single document read and allows atomic optimistic-locking updates (`findOneAndUpdate` on `_id` + `currentVersion`) without multi-document transactions.

**Finding accessible documents at scale:**
`Document` has compound indexes on `{ owner: 1, deletedAt: 1 }`, `{ 'sharedWith.user': 1, deletedAt: 1 }`, `{ 'sharedWith.group': 1, deletedAt: 1 }`, `{ fileType: 1, deletedAt: 1 }`, and `{ purgeAt: 1 }`. `ShareLink` is indexed on `{ token: 1 }`, `{ document: 1 }`, and `{ expiresAt: 1 }`. For a given user, their accessible documents are those where `owner === userId`, `sharedWith.user === userId`, or `sharedWith.group` intersects the user's `Group` memberships (and all documents for `admin`). As document counts grow, pushing the `$or` visibility predicate into the MongoDB query itself (using the indexed `owner` and `sharedWith` fields) avoids scanning inaccessible documents in application memory.

---

## 3. Centralized Authorization Model

Every route enforces authorization in **two layers** on the server:
1. **Route-level middleware (`src/middleware/auth.ts`)**:
   - `authenticateJWT` is mounted on `/api/documents`, `/api/csv`, and `/api/admin` in `src/app.ts`. Only `/api/auth` and `/api/share/public/*` are unauthenticated.
   - `authorizeRoles([...])` enforces coarse role gates (e.g., all `/api/admin/*` routes require `admin`; `/upload` and `/share` require `admin` or `editor`).
2. **Resource-level policy engine (`src/policies/permissions.ts`)**:
   - Exposes `canView`, `canEdit`, `canDelete`, `canShare`, and `canCreateLink`.
   - `getCombinedDocumentAccess(userId, document)` merges direct `sharedWith.user` grants and `sharedWith.group` grants, taking the most permissive level (`edit` > `view`).
   - Role ceilings are always enforced first: a `viewer` returns `false` from `canEdit`, `canDelete`, `canShare`, and `canCreateLink` regardless of any share entry. An `editor` can never grant `edit` access when sharing.
   - Unauthorized single-document lookups (`GET /:id`, `GET /:id/download/:v`) return `404` so callers cannot probe whether an ID exists.

**Preventing forgotten checks:** Because `/api/documents` and `/api/admin` mount `authenticateJWT` at the router level in `app.ts`, no new endpoint added under those routers can accidentally skip authentication, and all resource checks call the shared `policies/permissions.ts` functions rather than duplicating inline conditionals.

---

## 4. Lifecycle of a Temporary View-Only Share Link

1. **Creation:** Owner or Admin calls `POST /api/documents/:id/link` with a duration (`15m`, `1h`, `24h`, `7d`) and optional label. The server generates a 32-byte (`crypto.randomBytes(32).toString('hex')`) unguessable token, stores `ShareLink` with `expiresAt`, and logs `link_create`.
2. **Use:** Opening `/share/:token` in the browser loads `PublicSharePage`, which calls `GET /api/share/public/:token/metadata` and `GET /api/share/public/:token/stream`. The token is **never** accepted by `authenticateJWT` (returns `403`), so the recipient cannot browse, edit, share, or list other documents.
3. **Expiry & Early Revocation:** Both public endpoints check `shareLink.expiresAt < new Date()` and `document.deletedAt`, returning `410 Gone` if expired/deleted (or `404` if revoked via `DELETE /api/documents/links/:linkId`). On the client, a 1-second countdown timer and a 15-second metadata poll immediately clear the rendered content and display a **"Link Expired"** screen when time runs out or the link is revoked mid-view.
4. **View-Only Trade-off:** The stream endpoint sets `Content-Disposition: inline` and `Cache-Control: no-store`. For TXT/CSV, content is rendered in a `<pre>` with `user-select: none`; for PDFs, it is embedded in an `<iframe>` with `#toolbar=0`. Because a browser must receive bytes to render a document, a determined user can still screenshot or inspect network responses; we accept this browser limitation while preventing casual "Save As" downloads and server-side caching.

---

## 5. Lifecycle of a Deleted Document

1. **Soft Delete:** Owner or Admin calls `DELETE /api/documents/:id`. The document is **not** removed from MongoDB or disk; instead `deletedAt = now`, `deletedBy = userId`, and `purgeAt = now + 7 days` are set.
2. **Visibility in Trash:**
   - **Shared users (non-owner, non-admin)** still see the document's `filename`, `deletedBy`, and `deletedAt` in their document list, with `versions: []`, `size: 0`, and `currentVersion: 0` stripped. Downloads, edits, and sharing return `404`.
   - **Owners and Admins** see the full trashed document in the **Trash** tab, can inspect/download it, **Restore** it (`POST /:id/restore` clears `deletedAt`, `deletedBy`, and `purgeAt`, bringing back all `versions[]` and `sharedWith[]` untouched), or **Delete Forever** (`DELETE /:id/permanent`).
   - **Temporary share links** to a soft-deleted document immediately return `410 Gone`.
3. **Automatic Purge:** A background job in `src/index.ts` runs on startup and every 24 hours, querying `{ purgeAt: { $lte: new Date() } }`, deleting every version file from disk, deleting associated `ShareLink` documents, and removing the `Document` record.

---

## 6. Immediate Propagation of Role and Group Changes

- **Role changes:** JWTs contain only `{ userId }` — **never** the user's role. On every authenticated request, `authenticateJWT` queries `User.findById(decoded.userId).select('_id role email name')`. When an Admin updates a user's role via `PUT /api/admin/users/:id/role`, the user's very next API call uses the new role immediately without re-logging in. The frontend also calls `GET /api/auth/me` on refresh to sync UI controls.
- **Group changes:** `getCombinedDocumentAccess()` queries `Group.find({ members: userId })` live on every permission check rather than caching group memberships in the JWT or session. Removing a user from a group via `DELETE /api/admin/groups/:id/members/:userId` revokes group-derived access on the user's very next request.

---

## 7. Partial Failures & Concurrent Operations

- **Concurrent version uploads:** Two simultaneous uploads to the same `documentId` both write unique UUID files to disk via Multer, then enter an optimistic-locking retry loop (`MAX_RETRIES = 5`) using `Document.findOneAndUpdate({ _id: documentId, currentVersion: existingDocument.currentVersion }, { $inc: { currentVersion: 1 }, $push: { versions: newVersion }, $set: { size } })`. The first writer succeeds atomically; the second gets `null`, re-reads the updated `currentVersion`, and retries with `versionNumber + 1`. Neither version is lost and no file is left unreferenced.
- **Upload failure halfway through:** If validation, authorization, or DB persistence fails after Multer writes the temp file to `uploads/`, the `catch` / error branches call `unlinkSync(req.file.path)` so orphan files do not accumulate on disk.
- **Permanent delete failure:** Files are deleted from disk (`deleteFile` ignores `ENOENT` so retries are idempotent), followed by `ShareLink.deleteMany` and `Document.deleteOne`.

---

## 8. Running on AWS in Production

- **Compute:** Containerized Express API + CSV service on **AWS ECS (Fargate)** behind an **Application Load Balancer (ALB)** with HTTPS (ACM certificates); React static bundle hosted on **S3 + CloudFront**.
- **Database & Storage:** **MongoDB Atlas** (managed replica set in a private VPC) for metadata/ACLs; **Amazon S3** (private bucket with SSE-S3/KMS encryption and versioning) replacing local `uploads/`.
- **Private Downloads:** S3 bucket blocks all public access. After `canView()` passes on the API server, the API generates a short-lived (e.g., 60-second) **S3 pre-signed URL** (or streams from S3) so unauthenticated users cannot bypass authorization.
- **Secrets:** `JWT_SECRET` and `MONGODB_URI` stored in **AWS Secrets Manager** and injected as ECS task environment variables—never baked into Docker images or `.env` files.

---

## 9. Multi-Instance Scaling Behind a Load Balancer

If multiple copies of the backend run behind a load balancer:
1. **Local disk `uploads/` is not shared:** A file uploaded to Instance A would `ENOENT` when downloaded from Instance B. **Fix:** Move file storage to shared object storage (Amazon S3 / MinIO) via a storage adapter.
2. **Duplicate background purge jobs:** Every instance's `setInterval(purgeExpiredDocuments)` would run concurrently. **Fix:** Run the purge as a single scheduled job (e.g., Kubernetes CronJob / AWS EventBridge + ECS task) or use a MongoDB distributed lock (`findOneAndUpdate` lease).
3. **In-memory rate limiting / Multer temp space:** Each container needs ephemeral disk or streaming directly to S3 (`multer-s3`) to avoid filling container storage.

---

## 10. Deliberate Omissions & Next Steps

- **Deliberately omitted:** User registration, password reset, and SSO (out of scope per brief); real-time WebSocket push for role/expiry changes (handled via per-request DB checks and 15s polling on public links); S3 adapter (kept local disk per brief).
- **Next steps:** Swap `fileHandler.ts` to an S3-compatible client (MinIO locally, S3 in AWS), add Express rate-limiting on `/api/auth/login` and `/api/share/public/*`, and add WebSocket/SSE notifications for instant UI updates when roles or links change.

---

## Threat-Model Note

1. **ID enumeration / IDOR:** Attackers guessing MongoDB ObjectIds on `/api/documents/:id` or `/download/:v`. *Defended:* all unauthorized reads return `404` and all queries filter by `canView`.
2. **Privilege escalation via stale JWT:** A demoted user replaying an old token. *Defended:* `authenticateJWT` loads the live role from MongoDB on every request.
3. **Share-link token misuse:** Using a public share token against authenticated endpoints or after expiry/deletion. *Defended:* 256-bit random tokens, separate public router, strict `410` on expiry/soft-delete.
4. **Path traversal / oversized uploads / MIME spoofing:** *Defended:* UUID-generated filenames on disk, 5 MB Multer limit, extension + MIME validation.
5. **Not handled (accepted):** Brute-force login rate limiting (out of scope for demo) and client-side screenshots/network inspection of view-only shared documents (inherent to browser rendering).
