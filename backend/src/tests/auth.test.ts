import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../app';
import User from '../models/User';
import Document from '../models/Document';
import Group from '../models/Group';
import ShareLink from '../models/ShareLink';
import { hashPassword, generateToken } from '../utils/crypto';
import { readFileContent, getFilePath, setUploadsDir } from '../utils/fileHandler';
import { unlinkSync, writeFileSync } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { IDocument, IUser } from '../types';

const UPLOADS_TEST_DIR = path.join(__dirname, '..', '..', 'uploads_test');

let mongoServer: any = null;
let adminToken: string, editorToken: string, charlieEditorToken: string, viewerToken: string;
let adminId: string, editorId: string, charlieEditorId: string, viewerId: string;

const createDummyFile = (filename: string, content: string = 'test content') => {
  const filePath = path.join(UPLOADS_TEST_DIR, filename);
  writeFileSync(filePath, content);
  return filePath;
};

beforeAll(async () => {
  await fs.mkdir(UPLOADS_TEST_DIR, { recursive: true });
  setUploadsDir(UPLOADS_TEST_DIR);

  let mongoUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  if (!mongoUri) {
    // Dynamically load mongodb-memory-server if available
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { MongoMemoryServer } = require('mongodb-memory-server');
    mongoServer = await MongoMemoryServer.create();
    mongoUri = mongoServer.getUri();
  }
  await mongoose.connect(mongoUri!);

  await User.deleteMany({});
  const hashedPassword = await hashPassword('password123');

  const alice = await User.create({ name: 'Alice Admin', email: 'alice@test.com', password: hashedPassword, role: 'admin' });
  const bob = await User.create({ name: 'Bob Editor', email: 'bob@test.com', password: hashedPassword, role: 'editor' });
  const charlie = await User.create({ name: 'Charlie Editor', email: 'charlie@test.com', password: hashedPassword, role: 'editor' });
  const david = await User.create({ name: 'David Viewer', email: 'david@test.com', password: hashedPassword, role: 'viewer' });

  adminId = alice._id!.toString();
  editorId = bob._id!.toString();
  charlieEditorId = charlie._id!.toString();
  viewerId = david._id!.toString();

  adminToken = generateToken(adminId);
  editorToken = generateToken(editorId);
  charlieEditorToken = generateToken(charlieEditorId);
  viewerToken = generateToken(viewerId);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
  await fs.rm(UPLOADS_TEST_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  await Document.deleteMany({});
  await Group.deleteMany({});
  await ShareLink.deleteMany({});

  // Reset roles to baseline before each test
  await User.findByIdAndUpdate(adminId, { role: 'admin' });
  await User.findByIdAndUpdate(editorId, { role: 'editor' });
  await User.findByIdAndUpdate(charlieEditorId, { role: 'editor' });
  await User.findByIdAndUpdate(viewerId, { role: 'viewer' });

  const files = await fs.readdir(UPLOADS_TEST_DIR);
  for (const file of files) {
    unlinkSync(path.join(UPLOADS_TEST_DIR, file));
  }
});

describe('Authentication', () => {
  it('should allow a registered user to log in and get a token', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@test.com', password: 'password123' });

    expect(res.statusCode).toEqual(200);
    expect(res.body).toHaveProperty('token');
    expect(res.body.user.role).toEqual('admin');
  });

  it('should reject login with invalid credentials', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@test.com', password: 'wrongpassword' });

    expect(res.statusCode).toEqual(401);
    expect(res.body.message).toEqual('Invalid credentials');
  });
});

describe('Document Management & Role Authorization', () => {
  it('Admin can upload a PDF document', async () => {
    const filePath = createDummyFile('test_admin.pdf');
    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', filePath);

    expect(res.statusCode).toEqual(201);
    expect(res.body.filename).toEqual('test_admin.pdf');
    expect(res.body.fileType).toEqual('pdf');
    expect(res.body.currentVersion).toEqual(1);
    expect(res.body.versions).toHaveLength(1);
  });

  it('Editor (Bob) can upload a CSV document', async () => {
    const filePath = createDummyFile('test_bob.csv', 'col1,col2\n1,2');
    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${editorToken}`)
      .attach('document', filePath);

    expect(res.statusCode).toEqual(201);
    expect(res.body.filename).toEqual('test_bob.csv');
    expect(res.body.fileType).toEqual('csv');
  });

  it('Viewer (David) CANNOT upload a document', async () => {
    const filePath = createDummyFile('test_david.txt');
    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${viewerToken}`)
      .attach('document', filePath);

    expect(res.statusCode).toEqual(403);
  });

  it('Rejects unsupported file types with 400', async () => {
    const filePath = createDummyFile('bad_file.exe', 'binary');
    const res = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', filePath);

    expect(res.statusCode).toEqual(400);
  });

  it('Admin sees all documents; Editor sees only owned or shared documents', async () => {
    const filePath1 = createDummyFile('editor_doc1.pdf');
    const filePath2 = createDummyFile('admin_doc1.csv');

    const editorDocRes = await request(app).post('/api/documents/upload').set('Authorization', `Bearer ${editorToken}`).attach('document', filePath1);
    const editorDocId = editorDocRes.body._id;

    const adminDocRes = await request(app).post('/api/documents/upload').set('Authorization', `Bearer ${adminToken}`).attach('document', filePath2);
    const adminDocId = adminDocRes.body._id;

    // Before sharing, Bob sees only 1
    let res = await request(app).get('/api/documents').set('Authorization', `Bearer ${editorToken}`);
    expect(res.body).toHaveLength(1);

    // Share admin_doc1 with Bob
    await request(app)
      .post(`/api/documents/${adminDocId}/share`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shareWithId: editorId, shareWithType: 'user', access: 'view' });

    res = await request(app).get('/api/documents').set('Authorization', `Bearer ${editorToken}`);
    expect(res.statusCode).toEqual(200);
    expect(res.body).toHaveLength(2);
    expect(res.body.some((doc: IDocument) => doc._id === editorDocId)).toBe(true);
    expect(res.body.some((doc: IDocument) => doc._id === adminDocId)).toBe(true);
  });

  it('Search by filename and filter by fileType', async () => {
    await request(app).post('/api/documents/upload').set('Authorization', `Bearer ${adminToken}`).attach('document', createDummyFile('report_2023.pdf'));
    await request(app).post('/api/documents/upload').set('Authorization', `Bearer ${adminToken}`).attach('document', createDummyFile('data_export.csv'));
    await request(app).post('/api/documents/upload').set('Authorization', `Bearer ${adminToken}`).attach('document', createDummyFile('report_final.pdf'));

    let res = await request(app).get('/api/documents?search=report').set('Authorization', `Bearer ${adminToken}`);
    expect(res.statusCode).toEqual(200);
    expect(res.body).toHaveLength(2);

    res = await request(app).get('/api/documents?fileType=csv').set('Authorization', `Bearer ${adminToken}`);
    expect(res.statusCode).toEqual(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].filename).toEqual('data_export.csv');
  });

  it('Versioning & downloading earlier versions', async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('download_test.txt', 'version 1 content'));
    const documentId = uploadRes.body._id;

    await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('documentId', documentId)
      .attach('document', createDummyFile('download_test_v2.txt', 'version 2 content'));

    let res = await request(app).get(`/api/documents/${documentId}/download/1`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.statusCode).toEqual(200);
    expect(res.text).toEqual('version 1 content');

    res = await request(app).get(`/api/documents/${documentId}/download/2`).set('Authorization', `Bearer ${adminToken}`);
    expect(res.statusCode).toEqual(200);
    expect(res.text).toEqual('version 2 content');
  });

  it('Viewer CANNOT upload new version and CANNOT be granted edit access', async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('viewer_version_doc.pdf'));
    const documentId = uploadRes.body._id;

    // Attempting to grant edit access to a viewer is rejected
    const shareRes = await request(app)
      .post(`/api/documents/${documentId}/share`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shareWithId: viewerId, shareWithType: 'user', access: 'edit' });
    expect(shareRes.statusCode).toEqual(400);

    // Viewer attempting to upload a new version is rejected with 403
    const updateRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${viewerToken}`)
      .field('documentId', documentId)
      .attach('document', createDummyFile('viewer_version_doc_v2.pdf'));
    expect(updateRes.statusCode).toEqual(403);
  });

  it('Returns 404 for unauthorized ID guessing & hides unshared docs from list/search', async () => {
    const adminDocRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('secret_admin_doc.pdf'));
    const adminDocId = adminDocRes.body._id;

    // Charlie (another editor) guessing ID -> 404
    let res = await request(app).get(`/api/documents/${adminDocId}`).set('Authorization', `Bearer ${charlieEditorToken}`);
    expect(res.statusCode).toEqual(404);

    // David (viewer) guessing ID -> 404
    res = await request(app).get(`/api/documents/${adminDocId}`).set('Authorization', `Bearer ${viewerToken}`);
    expect(res.statusCode).toEqual(404);

    // Charlie search -> empty
    res = await request(app).get('/api/documents?search=secret').set('Authorization', `Bearer ${charlieEditorToken}`);
    expect(res.body).toHaveLength(0);
  });

  it('Editor cannot grant edit access when sharing', async () => {
    const docRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${editorToken}`)
      .attach('document', createDummyFile('editor_share_test.txt'));
    const documentId = docRes.body._id;

    const res = await request(app)
      .post(`/api/documents/${documentId}/share`)
      .set('Authorization', `Bearer ${editorToken}`)
      .send({ shareWithId: charlieEditorId, shareWithType: 'user', access: 'edit' });

    expect(res.statusCode).toEqual(403);
    expect(res.body.message).toEqual('Editors cannot grant edit access.');
  });

  it('Soft delete, shared metadata visibility, restore, and permanent delete', async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('soft_delete_doc.pdf', 'initial content'));
    const documentId = uploadRes.body._id;
    const storagePath = uploadRes.body.versions[0].storagePath;

    await request(app)
      .post(`/api/documents/${documentId}/share`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shareWithId: editorId, shareWithType: 'user', access: 'view' });

    // Soft delete
    const deleteRes = await request(app).delete(`/api/documents/${documentId}`).set('Authorization', `Bearer ${adminToken}`);
    expect(deleteRes.statusCode).toEqual(200);

    // Shared user (Bob) sees deleted metadata in doc list, but no content/versions
    const bobListRes = await request(app).get('/api/documents').set('Authorization', `Bearer ${editorToken}`);
    const docInBobList = bobListRes.body.find((doc: IDocument) => doc._id === documentId);
    expect(docInBobList).toBeDefined();
    expect(docInBobList.deletedAt).toBeDefined();
    expect(docInBobList.deletedBy).toBeDefined();
    expect(docInBobList.versions).toHaveLength(0);

    // Shared user CANNOT download trashed doc
    const bobDownloadRes = await request(app).get(`/api/documents/${documentId}/download/1`).set('Authorization', `Bearer ${editorToken}`);
    expect(bobDownloadRes.statusCode).toEqual(404);

    // Shared user CANNOT restore
    const bobRestoreRes = await request(app).post(`/api/documents/${documentId}/restore`).set('Authorization', `Bearer ${editorToken}`);
    expect(bobRestoreRes.statusCode).toEqual(403);

    // Admin restores
    const restoreRes = await request(app).post(`/api/documents/${documentId}/restore`).set('Authorization', `Bearer ${adminToken}`);
    expect(restoreRes.statusCode).toEqual(200);

    // Bob can download again after restore
    const bobDownloadAfter = await request(app).get(`/api/documents/${documentId}/download/1`).set('Authorization', `Bearer ${editorToken}`);
    expect(bobDownloadAfter.statusCode).toEqual(200);

    // Admin permanently deletes
    const permDeleteRes = await request(app).delete(`/api/documents/${documentId}/permanent`).set('Authorization', `Bearer ${adminToken}`);
    expect(permDeleteRes.statusCode).toEqual(200);

    const finalDoc = await Document.findById(documentId);
    expect(finalDoc).toBeNull();

    let fileExists = true;
    try { await readFileContent(getFilePath(storagePath)); } catch { fileExists = false; }
    expect(fileExists).toBe(false);
  });
});

describe('Temporary Share Links', () => {
  let documentId: string;

  beforeEach(async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('share_link_doc.txt', 'share link content'));
    documentId = uploadRes.body._id;
  });

  it('Owner/Admin can create link; public user can view metadata & stream inline', async () => {
    const createRes = await request(app)
      .post(`/api/documents/${documentId}/link`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ duration: '1h' });
    expect(createRes.statusCode).toEqual(201);
    const token = createRes.body.token;

    const metaRes = await request(app).get(`/api/share/public/${token}/metadata`);
    expect(metaRes.statusCode).toEqual(200);
    expect(metaRes.body.filename).toEqual('share_link_doc.txt');

    const streamRes = await request(app).get(`/api/share/public/${token}/stream`);
    expect(streamRes.statusCode).toEqual(200);
    expect(streamRes.text).toEqual('share link content');
    expect(streamRes.header['content-disposition']).toContain('inline');
  });

  it('Expired share link returns 410 Gone', async () => {
    const createRes = await request(app)
      .post(`/api/documents/${documentId}/link`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ duration: '15m' });
    const token = createRes.body.token;

    // Simulate expiry in DB
    await ShareLink.updateOne({ _id: createRes.body._id }, { expiresAt: new Date(Date.now() - 1000) });

    const expiredRes = await request(app).get(`/api/share/public/${token}/metadata`);
    expect(expiredRes.statusCode).toEqual(410);
    expect(expiredRes.body.error).toEqual('Link expired');
  });

  it('Revoked share link immediately loses access', async () => {
    const createRes = await request(app)
      .post(`/api/documents/${documentId}/link`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ duration: '1h' });
    const { token, _id: linkId } = createRes.body;

    await request(app).delete(`/api/documents/links/${linkId}`).set('Authorization', `Bearer ${adminToken}`);

    const revokedRes = await request(app).get(`/api/share/public/${token}/metadata`);
    expect(revokedRes.statusCode).toEqual(404);
  });

  it('Share link token cannot be used on authenticated endpoints', async () => {
    const createRes = await request(app)
      .post(`/api/documents/${documentId}/link`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ duration: '1h' });
    const token = createRes.body.token;

    const res = await request(app).get('/api/documents').set('Authorization', `Bearer ${token}`);
    expect(res.statusCode).toEqual(403);
  });
});

describe('Immediate Role & Group Changes', () => {
  it('Role demotion takes effect immediately on the next request with same JWT', async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${editorToken}`)
      .attach('document', createDummyFile('bob_doc.txt', 'v1'));
    const documentId = uploadRes.body._id;

    // Admin demotes Bob to viewer
    const demoteRes = await request(app)
      .put(`/api/admin/users/${editorId}/role`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'viewer' });
    expect(demoteRes.statusCode).toEqual(200);

    // Bob tries to upload a new version with the SAME JWT -> 403 immediately
    const failRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${editorToken}`)
      .field('documentId', documentId)
      .attach('document', createDummyFile('bob_doc_v2.txt', 'v2'));
    expect(failRes.statusCode).toEqual(403);
  });

  it('Group access & immediate revocation on member removal', async () => {
    const groupRes = await request(app)
      .post('/api/admin/groups')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'TestGroup' });
    const groupId = groupRes.body._id;

    await request(app)
      .post(`/api/admin/groups/${groupId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ userId: viewerId });

    const docRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('group_doc.pdf'));
    const documentId = docRes.body._id;

    await request(app)
      .post(`/api/documents/${documentId}/share`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ shareWithId: groupId, shareWithType: 'group', access: 'view' });

    // David can view via group
    let davidView = await request(app).get(`/api/documents/${documentId}`).set('Authorization', `Bearer ${viewerToken}`);
    expect(davidView.statusCode).toEqual(200);

    // Remove David from group -> immediate loss of access
    await request(app).delete(`/api/admin/groups/${groupId}/members/${viewerId}`).set('Authorization', `Bearer ${adminToken}`);

    davidView = await request(app).get(`/api/documents/${documentId}`).set('Authorization', `Bearer ${viewerToken}`);
    expect(davidView.statusCode).toEqual(404);
  });
});

describe('Concurrent Versioning', () => {
  it('Handles simultaneous version uploads without losing versions or leaving unreferenced files', async () => {
    const uploadRes = await request(app)
      .post('/api/documents/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('document', createDummyFile('concurrent_doc.txt', 'version 1'));
    const documentId = uploadRes.body._id;

    const [res2, res3] = await Promise.all([
      request(app)
        .post('/api/documents/upload')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('documentId', documentId)
        .attach('document', createDummyFile('concurrent_v2.txt', 'version 2')),
      request(app)
        .post('/api/documents/upload')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('documentId', documentId)
        .attach('document', createDummyFile('concurrent_v3.txt', 'version 3')),
    ]);

    expect(res2.statusCode).toEqual(200);
    expect(res3.statusCode).toEqual(200);

    const finalDoc = await Document.findById(documentId).lean();
    expect(finalDoc!.currentVersion).toEqual(3);
    expect(finalDoc!.versions).toHaveLength(3);
    const versionNumbers = finalDoc!.versions.map(v => v.versionNumber).sort((a, b) => a - b);
    expect(versionNumbers).toEqual([1, 2, 3]);

    // Verify all 3 files exist on disk
    for (const v of finalDoc!.versions) {
      const buf = await readFileContent(getFilePath(v.storagePath));
      expect(buf.length).toBeGreaterThan(0);
    }
  }, 20000);
});
