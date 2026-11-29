# AI Development Transcript — Secure Document Workspace

## Prompt 1: Architecture & Data Model Planning
**User:**
I am building a Secure Document Workspace using TypeScript, Express.js, MongoDB (Mongoose), and React (Vite). Before generating code, let's lock down the data model and authorization boundaries:
- 4 seeded users: Alice (Admin), Bob (Editor), Charlie (Editor), David (Viewer).
- Centralized server-side authorization with strict role ceilings (Viewers can never write/delete; Editors can only share with `view` access).
- Immediate role and group revocation for already-signed-in users.
- Soft delete with 7-day auto-purge, temporary view-only links that expire live, and safe concurrent version uploads.
Propose the Mongoose schemas and the authorization design.

**Assistant:**
Recommended design:
1. **Collections:** `users`, `groups` (`memberIds`), `documents` (embedded `versions[]`, `userShares[]`, `groupShares[]`, plus `deletedAt`, `deletedBy`, `purgeAt`), and `shareLinks` (`token`, `documentId`, `expiresAt`, `revoked`).
2. **Auth:** Issue JWTs containing `{ userId, role }` and validate them in `authMiddleware`.
3. **Policy:** Centralize checks in `src/policies/permissions.ts` (`canView`, `canEdit`, `canDelete`, `canShare`, `canManageTrash`, `canCreateLink`).
4. **Concurrency:** Store files with UUID names via Multer and increment `currentVersion` atomically with `findOneAndUpdate`.

---

## Prompt 2: Correcting JWT Role Caching & 404 Visibility
**User:**
Two corrections before we write code:
1. Do NOT embed `role` in the JWT payload. Store only `userId` in the token, and have `authMiddleware` fetch the user's live `role` and `groupIds` from MongoDB on every request so admin role changes and group removals take effect immediately.
2. For unauthorized document ID requests, return `404 Not Found` instead of `403 Forbidden` so users cannot probe or confirm whether another user's document exists.

Generate the complete `backend/src/` implementation (`models/`, `middleware/auth.ts`, `middleware/upload.ts`, `policies/permissions.ts`, `routes/`, `seed.ts`, `app.ts`, `index.ts`).

**Assistant:**
Generated the backend modules:
- `src/middleware/auth.ts`: Verifies JWT (`userId` only), queries `User.findById(userId)` and `Group.find({ memberIds: userId })`, and attaches `req.user` with live `role` and `groupIds`.
- `src/middleware/upload.ts`: Multer disk storage writing UUID filenames to `backend/uploads/`, enforcing PDF/CSV/TXT allowlist and 5 MB max size.
- `src/policies/permissions.ts`: Single source of truth computing effective access (`owner` > merged `userShares` + `groupShares`, capped by role ceiling).
- `src/routes/documents.routes.ts`: Search/filter, upload, atomic `$inc` concurrent versioning with `fs.promises.unlink` cleanup on DB failure, soft delete/restore/permanent delete, and `404` on unauthorized access.
- `src/routes/links.routes.ts`: Public view-only endpoints returning `410 Gone` on expired, revoked, or trashed documents, streaming with `Content-Disposition: inline`.
- `src/routes/admin.routes.ts`: Admin-only role updates and group management.
- `src/index.ts`: Starts Express and registers a periodic background sweep purging trashed documents past `purgeAt`.

---

## Prompt 3: Fixing TypeScript Config & Mongoose Warning
**User:**
`tsc` failed because the default `tsconfig.json` used `module: "nodenext"` and `verbatimModuleSyntax: true`, causing CommonJS import errors with Express/Mongoose. I switched `backend/tsconfig.json` to `module: "CommonJS"`, `moduleResolution: "node"`, and `types: ["node"]`. Now `npm run build` passes with 0 errors.

Also, `ShareLink.ts` triggers a Mongoose warning: `Duplicate schema index on {"token":1}`. Clean up the duplicate index definition.

**Assistant:**
Removed the redundant `index: true` on `token` in `src/models/ShareLink.ts` since `unique: true` already creates the index.

---

## Prompt 4: Automated Authorization Test Suite
**User:**
Write a Vitest + Supertest suite in `backend/src/tests/auth.test.ts` that runs against `TEST_MONGODB_URI` (defaulting to `mongodb://localhost:27017/docworkspace_test`) and verifies:
- Full role matrix (Admin, Editor, Viewer) across upload, list, search, download, versioning, sharing, trash, and admin endpoints.
- Unauthorized ID guessing returns `404` and hides docs from lists/search.
- Viewer ceiling and Editor share-level restriction (`view` only).
- Soft delete visibility for shared users, restore integrity, and permanent delete file cleanup.
- Temporary links: active inline view, `410 Gone` on expiry and early revocation, and rejection on authenticated routes.
- Immediate role demotion and group removal using the same active JWT.
- Simultaneous version uploads via `Promise.all` producing distinct sequential versions with no lost files.

**Assistant:**
Created `backend/src/tests/auth.test.ts` covering all 20 authorization and challenge-feature assertions.

**User:**
Ran `$env:TEST_MONGODB_URI="mongodb://localhost:27017/docworkspace_test"; npm test` — all 20/20 tests passed in 2.55s.

---

## Prompt 5: React Frontend & Live-Expiring Public Viewer
**User:**
Build the React + TypeScript frontend in `frontend/src/` connected to `http://localhost:5000`:
- Login page with quick-fill demo buttons for Alice, Bob, Charlie, and David (JWT persisted in `localStorage`).
- Workspace with filename search, file type filter (All/PDF/CSV/TXT), Active vs. Trash tabs, upload modal with validation, version history modal, user/group share modal, and temporary link management.
- Trashed docs shared with non-owners display filename, `deletedBy`, and `deletedAt` with download disabled.
- Admin panel for immediate role changes and group membership management.
- Public `/share/:token` route that renders the document inline with a live countdown timer and polls the server so an open tab immediately switches to "Link expired" when time runs out or the link is revoked.

**Assistant:**
Implemented `frontend/src/api.ts`, `Login.tsx`, `Workspace.tsx`, and `PublicLink.tsx`. Verified `npm run build` (`tsc -b && vite build`) passes with 0 errors.

---

## Prompt 6: Architecture Documentation & Final Verification
**User:**
Draft `ARCHITECTURE.md` covering all 10 required design questions, an ASCII request-flow diagram, and a concise 5–10 line Threat-Model Note matching our actual implementation.

**Assistant:**
Generated `ARCHITECTURE.md` and `README.md` with setup instructions, seeded demo credentials, assumptions, decision notes, and known limitations.