import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { PDFDocument } from 'pdf-lib';
import { createServer as createViteServer } from 'vite';
import { initDatabase, getConfig, setConfig } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  safeCompareStrings,
  createSessionToken,
  hashToken,
  resolveSafePath,
  sanitizeFilename,
  parseCookieHeader,
  generateId,
} from './server/security.ts';
import { ensureSampleWorkspaceForTeacher } from './server/samplePdf.ts';

const PORT = Number(process.env.PORT || 3000);
const DATABASE_PATH = process.env.DATABASE_PATH || './data/foliodesk.sqlite';
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './data/uploads');
const ADMIN_EMAIL_ENV = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD || '';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = 'fd_session';

const ALLOWED_TELEMETRY_TYPES = new Set([
  'session_start',
  'session_save',
  'session_submit',
  'visibility_hidden',
  'visibility_visible',
  'window_blur',
  'window_focus',
  'pointer_enter',
  'pointer_leave',
  'pointer_down',
  'pointer_move',
  'keydown',
  'beforeinput',
  'input',
  'text_snapshot',
  'box_create',
  'box_move',
  'box_delete',
  'paste',
]);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = initDatabase(DATABASE_PATH);

interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: 'admin' | 'teacher' | 'student';
  status: 'pending' | 'approved' | 'rejected' | 'disabled';
  createdAt: string;
  approvedAt: string | null;
}

interface AuthedRequest extends Request {
  user?: AuthUser;
  authViaCookie?: boolean;
  sessionTokenHash?: string;
}

function mapUser(row: Record<string, unknown>): AuthUser {
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    role: row.role as AuthUser['role'],
    status: row.status as AuthUser['status'],
    createdAt: String(row.created_at),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
  };
}

function isEnvAdminConfigured(): boolean {
  return Boolean(ADMIN_EMAIL_ENV && ADMIN_PASSWORD_ENV);
}

function syncEnvAdminUser(): AuthUser | null {
  if (!isEnvAdminConfigured()) return null;
  const nowIso = new Date().toISOString();
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(ADMIN_EMAIL_ENV);
  if (existing) {
    db.prepare(`
      UPDATE users SET role = 'admin', status = 'approved', approved_at = COALESCE(approved_at, ?)
      WHERE id = ?
    `).run(nowIso, existing.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
    return updated ? mapUser(updated) : null;
  }
  const id = generateId();
  const hash = hashPassword(ADMIN_PASSWORD_ENV);
  db.prepare(`
    INSERT INTO users (id, email, full_name, password_hash, role, status, created_at, approved_at, is_sample)
    VALUES (?, ?, 'Administrator', ?, 'admin', 'approved', ?, ?, 0)
  `).run(id, ADMIN_EMAIL_ENV, hash, nowIso, nowIso);
  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return created ? mapUser(created) : null;
}

// Keep env-configured admin synced at startup
if (isEnvAdminConfigured()) {
  syncEnvAdminUser();
}

function getClaimedAdminEmail(): string | null {
  return getConfig(db, 'admin_email');
}

function needsAdminSetup(): boolean {
  if (isEnvAdminConfigured()) return false;
  const claimedHash = getConfig(db, 'admin_password_hash');
  return !claimedHash;
}

function issueSession(userId: string, res: Response, req: Request): string {
  const token = createSessionToken();
  const tokenHash = hashToken(token);
  const now = Date.now();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, now, now + SESSION_TTL_MS);

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const host = String(req.headers.host || '');
  const isLocalhost = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps || isLocalhost) {
    attrs.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    attrs.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
  return token;
}

function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0; SameSite=None; Secure; Partitioned`
  );
}

function getUserFromToken(rawToken: string | null): { user: AuthUser; tokenHash: string } | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db.prepare(`
    SELECT u.*, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { user: mapUser(row), tokenHash };
}

function verifyOriginForCookieMutation(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'FolioDesk') {
    return true;
  }
  const origin = req.headers.origin;
  if (!origin) return true; // non-browser or same-origin beacon
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const expectedHost = forwardedHost || String(req.headers.host || '');
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let viaCookie = false;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookieHeader(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      viaCookie = true;
    }
  }

  if (viaCookie && !verifyOriginForCookieMutation(req)) {
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }

  const found = getUserFromToken(token);
  if (!found) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  req.user = found.user;
  req.authViaCookie = viaCookie;
  req.sessionTokenHash = found.tokenHash;
  next();
}

function requireApproved(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.status !== 'approved') {
    res.status(403).json({ error: 'Account is awaiting administrator approval or disabled.' });
    return;
  }
  next();
}

function requireRole(...roles: Array<'admin' | 'teacher' | 'student'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

function safeJsonParse<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function insertTelemetryBatch(attemptId: string, events: unknown[]): number {
  const stmt = db.prepare(`
    INSERT INTO telemetry_events (
      id, attempt_id, ts, type, page, box_id, x_pct, y_pct,
      pointer_type, input_type, length_delta, text_snapshot, boxes_snapshot_json, meta_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let inserted = 0;
  for (const raw of events.slice(0, 500)) {
    if (!raw || typeof raw !== 'object') continue;
    const ev = raw as Record<string, unknown>;
    const type = typeof ev.type === 'string' ? ev.type : '';
    if (!ALLOWED_TELEMETRY_TYPES.has(type)) continue;

    const ts = typeof ev.ts === 'number' && Number.isFinite(ev.ts) ? Math.round(ev.ts) : Date.now();
    const page = typeof ev.page === 'number' && Number.isFinite(ev.page) ? Math.max(1, Math.round(ev.page)) : null;
    const boxId = typeof ev.boxId === 'string' ? ev.boxId.slice(0, 80) : null;
    const xPct = typeof ev.xPct === 'number' && Number.isFinite(ev.xPct) ? Math.max(0, Math.min(100, Number(ev.xPct.toFixed(3)))) : null;
    const yPct = typeof ev.yPct === 'number' && Number.isFinite(ev.yPct) ? Math.max(0, Math.min(100, Number(ev.yPct.toFixed(3)))) : null;
    const pointerType = typeof ev.pointerType === 'string' ? ev.pointerType.slice(0, 32) : null;

    // For paste events, explicitly drop clipboard content / snapshots so nothing pasted is logged here
    const isPaste = type === 'paste';
    const inputType = isPaste ? 'paste' : (typeof ev.inputType === 'string' ? ev.inputType.slice(0, 64) : null);
    const lengthDelta = isPaste ? null : (typeof ev.lengthDelta === 'number' && Number.isFinite(ev.lengthDelta) ? Math.round(ev.lengthDelta) : null);
    const textSnapshot = isPaste ? null : (typeof ev.textSnapshot === 'string' ? ev.textSnapshot.slice(0, 8000) : null);
    const boxesSnapshotJson = (!isPaste && Array.isArray(ev.boxesSnapshot))
      ? JSON.stringify(ev.boxesSnapshot.slice(0, 120))
      : null;

    let metaJson: string | null = null;
    if (!isPaste && ev.meta && typeof ev.meta === 'object' && !Array.isArray(ev.meta)) {
      metaJson = JSON.stringify(ev.meta).slice(0, 1000);
    }

    const id = typeof ev.id === 'string' && ev.id.length <= 80 ? ev.id : generateId();
    try {
      stmt.run(
        id,
        attemptId,
        ts,
        type,
        page,
        boxId,
        xPct,
        yPct,
        pointerType,
        inputType,
        lengthDelta,
        textSnapshot,
        boxesSnapshotJson,
        metaJson
      );
      inserted += 1;
    } catch {
      // Ignore duplicate event id retries gracefully
    }
  }
  return inserted;
}

function canStudentAccessAssignment(studentId: string, assignmentRow: Record<string, unknown>): boolean {
  const teacherId = String(assignmentRow.teacher_id);
  const enrolled = db.prepare(
    'SELECT 1 FROM teacher_students WHERE teacher_id = ? AND student_id = ?'
  ).get(teacherId, studentId);
  if (!enrolled) return false;
  if (Number(assignmentRow.assigned_all) === 1) return true;
  const direct = db.prepare(
    'SELECT 1 FROM assignment_students WHERE assignment_id = ? AND student_id = ?'
  ).get(String(assignmentRow.id), studentId);
  return Boolean(direct);
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, _file, cb) => {
    cb(null, `${generateId()}.pdf`);
  },
});

const uploadPdf = multer({
  storage: uploadStorage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const okMime = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!okMime) {
      cb(new Error('Only PDF files are allowed.'));
      return;
    }
    cb(null, true);
  },
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '6mb' }));
  app.use(express.text({ type: 'text/plain', limit: '4mb' }));

  // ── Health check ──
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ── Auth & First-Run Admin Setup ──
  app.get('/api/auth/bootstrap-state', (req, res) => {
    const adminEnvConfigured = isEnvAdminConfigured();
    const adminClaimed = Boolean(getConfig(db, 'admin_password_hash'));
    const authHeader = req.headers.authorization;
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : parseCookieHeader(req.headers.cookie)[SESSION_COOKIE_NAME] || null;
    const found = getUserFromToken(rawToken);
    res.json({
      adminEnvConfigured,
      adminClaimed,
      needsAdminSetup: needsAdminSetup(),
      user: found ? found.user : null,
    });
  });

  app.post('/api/auth/setup-admin', (req, res) => {
    if (!needsAdminSetup()) {
      res.status(409).json({ error: 'Administrator account is already configured.' });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || 'Administrator').trim().slice(0, 80) || 'Administrator';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const passwordHash = hashPassword(password);
    setConfig(db, 'admin_email', email);
    setConfig(db, 'admin_password_hash', passwordHash);

    const nowIso = new Date().toISOString();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    let userId: string;
    if (existing) {
      userId = String(existing.id);
      db.prepare(`
        UPDATE users SET full_name = ?, password_hash = ?, role = 'admin', status = 'approved', approved_at = ?
        WHERE id = ?
      `).run(fullName, passwordHash, nowIso, userId);
    } else {
      userId = generateId();
      db.prepare(`
        INSERT INTO users (id, email, full_name, password_hash, role, status, created_at, approved_at, is_sample)
        VALUES (?, ?, ?, ?, 'admin', 'approved', ?, ?, 0)
      `).run(userId, email, fullName, passwordHash, nowIso, nowIso);
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)!;
    const token = issueSession(userId, res, req);
    res.status(201).json({ token, user: mapUser(userRow) });
  });

  app.post('/api/auth/signup', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const fullName = String(req.body?.fullName || '').trim().slice(0, 100);
    const role = req.body?.role === 'teacher' ? 'teacher' : req.body?.role === 'student' ? 'student' : null;

    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Please enter your full name.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (!role) {
      res.status(400).json({ error: 'Please select teacher or student.' });
      return;
    }
    if (isEnvAdminConfigured() && email === ADMIN_EMAIL_ENV) {
      res.status(409).json({ error: 'That email address is already registered.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with that email already exists.' });
      return;
    }

    const id = generateId();
    const nowIso = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO users (id, email, full_name, password_hash, role, status, created_at, approved_at, is_sample)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, NULL, 0)
    `).run(id, email, fullName, passwordHash, role, nowIso);

    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id)!;
    res.status(201).json({
      user: mapUser(row),
      message: 'Account created and pending administrator approval.',
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    // 1. Check .env admin credentials directly (always overrides claimed fallback hash)
    if (isEnvAdminConfigured() && safeCompareStrings(email, ADMIN_EMAIL_ENV)) {
      if (!safeCompareStrings(password, ADMIN_PASSWORD_ENV)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const adminUser = syncEnvAdminUser();
      if (!adminUser) {
        res.status(500).json({ error: 'Unable to initialize administrator account.' });
        return;
      }
      const token = issueSession(adminUser.id, res, req);
      res.json({ token, user: adminUser });
      return;
    }

    // 2. Check claimed first-run admin hash if env admin is not set
    if (!isEnvAdminConfigured()) {
      const claimedEmail = getClaimedAdminEmail();
      const claimedHash = getConfig(db, 'admin_password_hash');
      if (claimedEmail && claimedHash && safeCompareStrings(email, claimedEmail)) {
        if (!verifyPassword(password, claimedHash)) {
          res.status(401).json({ error: 'Invalid email or password.' });
          return;
        }
        const row = db.prepare('SELECT * FROM users WHERE email = ?').get(claimedEmail);
        if (row) {
          const user = mapUser(row);
          const token = issueSession(user.id, res, req);
          res.json({ token, user });
          return;
        }
      }
    }

    // 3. Regular DB users
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = mapUser(row);
    if (user.status === 'pending') {
      res.status(403).json({
        error: 'Your account is awaiting administrator approval.',
        status: 'pending',
        user,
      });
      return;
    }
    if (user.status === 'rejected') {
      res.status(403).json({
        error: 'Your registration request was rejected. Contact the administrator.',
        status: 'rejected',
      });
      return;
    }
    if (user.status === 'disabled') {
      res.status(403).json({
        error: 'Your account has been disabled. Contact the administrator.',
        status: 'disabled',
      });
      return;
    }

    const token = issueSession(user.id, res, req);
    res.json({ token, user });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    const authHeader = req.headers.authorization;
    const rawToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : parseCookieHeader(req.headers.cookie)[SESSION_COOKIE_NAME] || null;
    if (rawToken) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', authenticate, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  // ── Admin Routes ──
  app.get('/api/admin/users', authenticate, requireApproved, requireRole('admin'), (_req, res) => {
    const rows = db.prepare(`
      SELECT id, email, full_name, role, status, created_at, approved_at, is_sample
      FROM users
      ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'disabled' THEN 2 ELSE 3 END, created_at DESC
    `).all();
    res.json({
      users: rows.map((r) => ({ ...mapUser(r), isSample: Boolean(r.is_sample) })),
    });
  });

  app.patch('/api/admin/users/:id', authenticate, requireApproved, requireRole('admin'), async (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const nextStatus = req.body?.status;
    const nextRole = req.body?.role;
    const validStatuses = new Set(['pending', 'approved', 'rejected', 'disabled']);
    const validRoles = new Set(['admin', 'teacher', 'student']);

    if (targetId === req.user!.id && nextStatus && nextStatus !== 'approved') {
      res.status(400).json({ error: 'You cannot disable or reject your own administrator account.' });
      return;
    }

    const status = nextStatus && validStatuses.has(nextStatus) ? String(nextStatus) : String(target.status);
    const role = nextRole && validRoles.has(nextRole) ? String(nextRole) : String(target.role);
    const approvedAt = status === 'approved' ? (target.approved_at ? String(target.approved_at) : new Date().toISOString()) : target.approved_at ? String(target.approved_at) : null;

    db.prepare(`
      UPDATE users SET status = ?, role = ?, approved_at = ?
      WHERE id = ?
    `).run(status, role, approvedAt, targetId);

    // Revoke active sessions if disabled/rejected
    if (status === 'disabled' || status === 'rejected' || status === 'pending') {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }

    // Auto-enroll newly approved students with approved teachers if none enrolled yet
    if (status === 'approved' && role === 'student') {
      const existingEnroll = db.prepare('SELECT COUNT(*) as cnt FROM teacher_students WHERE student_id = ?').get(targetId);
      if (!existingEnroll || Number(existingEnroll.cnt) === 0) {
        const teachers = db.prepare("SELECT id FROM users WHERE role = 'teacher' AND status = 'approved'").all();
        const nowIso = new Date().toISOString();
        for (const t of teachers) {
          db.prepare('INSERT OR IGNORE INTO teacher_students (teacher_id, student_id, enrolled_at) VALUES (?, ?, ?)').run(t.id, targetId, nowIso);
        }
      }
    }

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId)!;
    res.json({ user: mapUser(updated) });
  });

  app.delete('/api/admin/users/:id', authenticate, requireApproved, requireRole('admin'), (req: AuthedRequest, res) => {
    const targetId = String(req.params.id);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    res.json({ ok: true });
  });

  app.get('/api/admin/enrollments', authenticate, requireApproved, requireRole('admin'), (_req, res) => {
    const rows = db.prepare(`
      SELECT ts.teacher_id, ts.student_id, ts.enrolled_at,
             t.full_name as teacher_name, t.email as teacher_email,
             s.full_name as student_name, s.email as student_email
      FROM teacher_students ts
      JOIN users t ON t.id = ts.teacher_id
      JOIN users s ON s.id = ts.student_id
      ORDER BY ts.enrolled_at DESC
    `).all();
    res.json({
      enrollments: rows.map((r) => ({
        teacherId: String(r.teacher_id),
        studentId: String(r.student_id),
        enrolledAt: String(r.enrolled_at),
        teacherName: String(r.teacher_name),
        teacherEmail: String(r.teacher_email),
        studentName: String(r.student_name),
        studentEmail: String(r.student_email),
      })),
    });
  });

  app.post('/api/admin/enrollments', authenticate, requireApproved, requireRole('admin'), (req, res) => {
    const teacherId = String(req.body?.teacherId || '');
    const studentId = String(req.body?.studentId || '');
    if (!teacherId || !studentId) {
      res.status(400).json({ error: 'Teacher and student are required.' });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO teacher_students (teacher_id, student_id, enrolled_at) VALUES (?, ?, ?)').run(
      teacherId,
      studentId,
      new Date().toISOString()
    );
    res.status(201).json({ ok: true });
  });

  app.delete('/api/admin/enrollments', authenticate, requireApproved, requireRole('admin'), (req, res) => {
    const teacherId = String(req.body?.teacherId || req.query.teacherId || '');
    const studentId = String(req.body?.studentId || req.query.studentId || '');
    db.prepare('DELETE FROM teacher_students WHERE teacher_id = ? AND student_id = ?').run(teacherId, studentId);
    res.json({ ok: true });
  });

  // ── Teacher Classroom & Roster ──
  app.post('/api/teacher/seed-sample', authenticate, requireApproved, requireRole('teacher', 'admin'), async (req: AuthedRequest, res) => {
    try {
      await ensureSampleWorkspaceForTeacher(db, UPLOAD_DIR, req.user!.id);
      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to seed sample workspace:', err);
      res.status(500).json({ error: 'Could not create sample assignment.' });
    }
  });

  app.get('/api/teacher/students', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const rows = db.prepare(`
      SELECT u.id, u.email, u.full_name, u.status, u.is_sample, ts.enrolled_at,
        (SELECT COUNT(*) FROM attempts a
         JOIN assignments asg ON asg.id = a.assignment_id
         WHERE a.student_id = u.id AND asg.teacher_id = ? AND a.status = 'submitted') as submitted_count,
        (SELECT COUNT(*) FROM assignments asg
         WHERE asg.teacher_id = ?
           AND (asg.assigned_all = 1 OR EXISTS (
             SELECT 1 FROM assignment_students ast WHERE ast.assignment_id = asg.id AND ast.student_id = u.id
           ))) as assigned_count
      FROM teacher_students ts
      JOIN users u ON u.id = ts.student_id
      WHERE ts.teacher_id = ?
      ORDER BY u.full_name ASC
    `).all(req.user!.id, req.user!.id, req.user!.id);

    res.json({
      students: rows.map((r) => ({
        id: String(r.id),
        email: String(r.email),
        fullName: String(r.full_name),
        status: String(r.status),
        isSample: Boolean(r.is_sample),
        enrolledAt: String(r.enrolled_at),
        submittedCount: Number(r.submitted_count || 0),
        assignedCount: Number(r.assigned_count || 0),
      })),
    });
  });

  app.get('/api/teacher/available-students', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const rows = db.prepare(`
      SELECT u.id, u.email, u.full_name
      FROM users u
      WHERE u.role = 'student' AND u.status = 'approved'
        AND NOT EXISTS (
          SELECT 1 FROM teacher_students ts WHERE ts.teacher_id = ? AND ts.student_id = u.id
        )
      ORDER BY u.full_name ASC
    `).all(req.user!.id);
    res.json({
      students: rows.map((r) => ({
        id: String(r.id),
        email: String(r.email),
        fullName: String(r.full_name),
      })),
    });
  });

  app.post('/api/teacher/students', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const studentId = String(req.body?.studentId || '');
    const studentEmail = String(req.body?.email || '').trim().toLowerCase();
    let targetRow = null;
    if (studentId) {
      targetRow = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student' AND status = 'approved'").get(studentId);
    } else if (studentEmail) {
      targetRow = db.prepare("SELECT * FROM users WHERE email = ? AND role = 'student' AND status = 'approved'").get(studentEmail);
    }
    if (!targetRow) {
      res.status(404).json({ error: 'Approved student account not found.' });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO teacher_students (teacher_id, student_id, enrolled_at) VALUES (?, ?, ?)').run(
      req.user!.id,
      targetRow.id,
      new Date().toISOString()
    );
    res.status(201).json({ ok: true, student: mapUser(targetRow) });
  });

  app.delete('/api/teacher/students/:studentId', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    db.prepare('DELETE FROM teacher_students WHERE teacher_id = ? AND student_id = ?').run(
      req.user!.id,
      String(req.params.studentId)
    );
    res.json({ ok: true });
  });

  // ── Teacher PDF Library ──
  app.get('/api/teacher/pdfs', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const rows = req.user!.role === 'admin'
      ? db.prepare('SELECT * FROM pdfs ORDER BY created_at DESC').all()
      : db.prepare('SELECT * FROM pdfs WHERE teacher_id = ? ORDER BY created_at DESC').all(req.user!.id);
    res.json({
      pdfs: rows.map((r) => ({
        id: String(r.id),
        teacherId: String(r.teacher_id),
        title: String(r.title),
        originalName: String(r.original_name),
        fileSize: Number(r.file_size),
        pageCount: Number(r.page_count),
        createdAt: String(r.created_at),
      })),
    });
  });

  app.post('/api/teacher/pdfs', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    uploadPdf.single('file')(req, res, async (err: unknown) => {
      if (err) {
        const msg = err instanceof Error ? err.message : 'PDF upload failed.';
        res.status(400).json({ error: msg });
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please choose a PDF file to upload.' });
        return;
      }
      try {
        const buf = fs.readFileSync(file.path);
        const header = buf.subarray(0, 5).toString('ascii');
        if (header !== '%PDF-') {
          fs.unlinkSync(file.path);
          res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
          return;
        }
        let pageCount = 1;
        try {
          const parsedPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
          pageCount = Math.max(1, parsedPdf.getPageCount());
        } catch {
          pageCount = 1;
        }

        const id = generateId();
        const safeOriginal = sanitizeFilename(file.originalname);
        const title = String(req.body?.title || safeOriginal.replace(/\.pdf$/i, '')).trim().slice(0, 140) || 'Untitled PDF';
        const nowIso = new Date().toISOString();

        db.prepare(`
          INSERT INTO pdfs (id, teacher_id, title, original_name, storage_name, file_size, page_count, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, req.user!.id, title, safeOriginal, file.filename, file.size, pageCount, nowIso);

        res.status(201).json({
          pdf: {
            id,
            teacherId: req.user!.id,
            title,
            originalName: safeOriginal,
            fileSize: file.size,
            pageCount,
            createdAt: nowIso,
          },
        });
      } catch (uploadErr) {
        console.error('Error processing PDF:', uploadErr);
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        res.status(500).json({ error: 'Could not save uploaded PDF.' });
      }
    });
  });

  app.delete('/api/teacher/pdfs/:pdfId', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const pdfId = String(req.params.pdfId);
    const row = db.prepare('SELECT * FROM pdfs WHERE id = ?').get(pdfId);
    if (!row) {
      res.status(404).json({ error: 'PDF not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && String(row.teacher_id) !== req.user!.id) {
      res.status(403).json({ error: 'Not authorized to delete this PDF.' });
      return;
    }
    const resolved = resolveSafePath(UPLOAD_DIR, String(row.storage_name));
    db.prepare('DELETE FROM pdfs WHERE id = ?').run(pdfId);
    if (resolved && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    res.json({ ok: true });
  });

  // ── Shared Authenticated PDF Serving ──
  app.get('/api/pdfs/:pdfId/file', authenticate, requireApproved, (req: AuthedRequest, res) => {
    const pdfId = String(req.params.pdfId);
    const row = db.prepare('SELECT * FROM pdfs WHERE id = ?').get(pdfId);
    if (!row) {
      res.status(404).json({ error: 'PDF not found.' });
      return;
    }

    let allowed = req.user!.role === 'admin' || String(row.teacher_id) === req.user!.id;
    if (!allowed && req.user!.role === 'student') {
      const assignments = db.prepare('SELECT * FROM assignments WHERE pdf_id = ?').all(pdfId);
      allowed = assignments.some((a) => canStudentAccessAssignment(req.user!.id, a));
    }

    if (!allowed) {
      res.status(403).json({ error: 'You do not have access to this PDF.' });
      return;
    }

    const safePath = resolveSafePath(UPLOAD_DIR, String(row.storage_name));
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'PDF file is missing on disk.' });
      return;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(safePath);
  });

  // ── Teacher Assignments ──
  app.get('/api/teacher/assignments', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const rows = req.user!.role === 'admin'
      ? db.prepare(`
          SELECT a.*, p.title as pdf_title, p.page_count as pdf_page_count, u.full_name as teacher_name,
            (SELECT COUNT(DISTINCT at.student_id) FROM attempts at WHERE at.assignment_id = a.id AND at.status = 'submitted') as submitted_students,
            (SELECT COUNT(*) FROM attempts at WHERE at.assignment_id = a.id) as total_attempts
          FROM assignments a
          JOIN pdfs p ON p.id = a.pdf_id
          JOIN users u ON u.id = a.teacher_id
          ORDER BY a.created_at DESC
        `).all()
      : db.prepare(`
          SELECT a.*, p.title as pdf_title, p.page_count as pdf_page_count, u.full_name as teacher_name,
            (SELECT COUNT(DISTINCT at.student_id) FROM attempts at WHERE at.assignment_id = a.id AND at.status = 'submitted') as submitted_students,
            (SELECT COUNT(*) FROM attempts at WHERE at.assignment_id = a.id) as total_attempts
          FROM assignments a
          JOIN pdfs p ON p.id = a.pdf_id
          JOIN users u ON u.id = a.teacher_id
          WHERE a.teacher_id = ?
          ORDER BY a.created_at DESC
        `).all(req.user!.id);

    const assignments = rows.map((r) => {
      const targetRows = db.prepare('SELECT student_id FROM assignment_students WHERE assignment_id = ?').all(r.id);
      return {
        id: String(r.id),
        teacherId: String(r.teacher_id),
        teacherName: String(r.teacher_name),
        pdfId: String(r.pdf_id),
        pdfTitle: String(r.pdf_title),
        pdfPageCount: Number(r.pdf_page_count),
        title: String(r.title),
        instructions: String(r.instructions || ''),
        dueDate: r.due_date ? String(r.due_date) : null,
        annotations: safeJsonParse(r.annotations_json, []),
        assignedAll: Number(r.assigned_all) === 1,
        assignedStudentIds: targetRows.map((tr) => String(tr.student_id)),
        submittedStudents: Number(r.submitted_students || 0),
        totalAttempts: Number(r.total_attempts || 0),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });

    res.json({ assignments });
  });

  app.post('/api/teacher/assignments', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const pdfId = String(req.body?.pdfId || '');
    const title = String(req.body?.title || '').trim().slice(0, 160);
    const instructions = String(req.body?.instructions || '').trim().slice(0, 2000);
    const dueDate = req.body?.dueDate ? String(req.body.dueDate).slice(0, 32) : null;
    const annotations = Array.isArray(req.body?.annotations) ? req.body.annotations : [];
    const assignedAll = req.body?.assignedAll !== false;
    const assignedStudentIds = Array.isArray(req.body?.assignedStudentIds)
      ? req.body.assignedStudentIds.map((x: unknown) => String(x)).filter(Boolean)
      : [];

    if (!pdfId || !title) {
      res.status(400).json({ error: 'PDF document and assignment title are required.' });
      return;
    }

    const pdf = db.prepare('SELECT * FROM pdfs WHERE id = ?').get(pdfId);
    if (!pdf || (req.user!.role !== 'admin' && String(pdf.teacher_id) !== req.user!.id)) {
      res.status(404).json({ error: 'PDF document not found.' });
      return;
    }

    const id = generateId();
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO assignments (id, teacher_id, pdf_id, title, instructions, due_date, annotations_json, assigned_all, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      req.user!.id,
      pdfId,
      title,
      instructions,
      dueDate,
      JSON.stringify(annotations),
      assignedAll ? 1 : 0,
      nowIso,
      nowIso
    );

    if (!assignedAll) {
      const stmt = db.prepare('INSERT OR IGNORE INTO assignment_students (assignment_id, student_id) VALUES (?, ?)');
      for (const sid of assignedStudentIds) {
        stmt.run(id, sid);
      }
    }

    res.status(201).json({ id });
  });

  app.patch('/api/teacher/assignments/:id', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && String(existing.teacher_id) !== req.user!.id) {
      res.status(403).json({ error: 'Not authorized to update this assignment.' });
      return;
    }

    const title = req.body?.title != null ? String(req.body.title).trim().slice(0, 160) : String(existing.title);
    const instructions = req.body?.instructions != null ? String(req.body.instructions).trim().slice(0, 2000) : String(existing.instructions || '');
    const dueDate = req.body?.dueDate !== undefined ? (req.body.dueDate ? String(req.body.dueDate).slice(0, 32) : null) : (existing.due_date ? String(existing.due_date) : null);
    const annotationsJson = Array.isArray(req.body?.annotations) ? JSON.stringify(req.body.annotations) : String(existing.annotations_json);
    const assignedAll = req.body?.assignedAll !== undefined ? (req.body.assignedAll ? 1 : 0) : Number(existing.assigned_all);
    const nowIso = new Date().toISOString();

    db.prepare(`
      UPDATE assignments
      SET title = ?, instructions = ?, due_date = ?, annotations_json = ?, assigned_all = ?, updated_at = ?
      WHERE id = ?
    `).run(title, instructions, dueDate, annotationsJson, assignedAll, nowIso, id);

    if (Array.isArray(req.body?.assignedStudentIds)) {
      db.prepare('DELETE FROM assignment_students WHERE assignment_id = ?').run(id);
      if (assignedAll === 0) {
        const stmt = db.prepare('INSERT OR IGNORE INTO assignment_students (assignment_id, student_id) VALUES (?, ?)');
        for (const sid of req.body.assignedStudentIds) {
          stmt.run(id, String(sid));
        }
      }
    }

    res.json({ ok: true });
  });

  app.delete('/api/teacher/assignments/:id', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const existing = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && String(existing.teacher_id) !== req.user!.id) {
      res.status(403).json({ error: 'Not authorized to delete this assignment.' });
      return;
    }
    db.prepare('DELETE FROM assignments WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // ── Teacher Submissions & Review Timeline ──
  app.get('/api/teacher/assignments/:id/submissions', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const assignmentId = String(req.params.id);
    const asg = db.prepare('SELECT * FROM assignments WHERE id = ?').get(assignmentId);
    if (!asg || (req.user!.role !== 'admin' && String(asg.teacher_id) !== req.user!.id)) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }

    const rows = db.prepare(`
      SELECT a.*, u.full_name as student_name, u.email as student_email,
        (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id) as event_count,
        (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type = 'paste') as paste_count,
        (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('visibility_hidden', 'window_blur')) as focus_loss_count,
        (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('keydown', 'beforeinput', 'input', 'text_snapshot')) as typing_event_count
      FROM attempts a
      JOIN users u ON u.id = a.student_id
      WHERE a.assignment_id = ?
      ORDER BY u.full_name ASC, a.attempt_number DESC
    `).all(assignmentId);

    res.json({
      submissions: rows.map((r) => ({
        attemptId: String(r.id),
        assignmentId: String(r.assignment_id),
        assignmentTitle: String(asg.title),
        studentId: String(r.student_id),
        studentName: String(r.student_name),
        studentEmail: String(r.student_email),
        attemptNumber: Number(r.attempt_number),
        status: String(r.status),
        startedAt: Number(r.started_at),
        submittedAt: r.submitted_at ? Number(r.submitted_at) : null,
        updatedAt: Number(r.updated_at),
        eventCount: Number(r.event_count || 0),
        pasteCount: Number(r.paste_count || 0),
        focusLossCount: Number(r.focus_loss_count || 0),
        typingEventCount: Number(r.typing_event_count || 0),
      })),
    });
  });

  app.get('/api/teacher/students/:studentId/submissions', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const studentId = String(req.params.studentId);
    const rows = req.user!.role === 'admin'
      ? db.prepare(`
          SELECT a.*, asg.title as assignment_title, u.full_name as student_name, u.email as student_email,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id) as event_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type = 'paste') as paste_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('visibility_hidden', 'window_blur')) as focus_loss_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('keydown', 'beforeinput', 'input', 'text_snapshot')) as typing_event_count
          FROM attempts a
          JOIN assignments asg ON asg.id = a.assignment_id
          JOIN users u ON u.id = a.student_id
          WHERE a.student_id = ?
          ORDER BY a.updated_at DESC
        `).all(studentId)
      : db.prepare(`
          SELECT a.*, asg.title as assignment_title, u.full_name as student_name, u.email as student_email,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id) as event_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type = 'paste') as paste_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('visibility_hidden', 'window_blur')) as focus_loss_count,
            (SELECT COUNT(*) FROM telemetry_events e WHERE e.attempt_id = a.id AND e.type IN ('keydown', 'beforeinput', 'input', 'text_snapshot')) as typing_event_count
          FROM attempts a
          JOIN assignments asg ON asg.id = a.assignment_id
          JOIN users u ON u.id = a.student_id
          WHERE a.student_id = ? AND asg.teacher_id = ?
          ORDER BY a.updated_at DESC
        `).all(studentId, req.user!.id);

    res.json({
      submissions: rows.map((r) => ({
        attemptId: String(r.id),
        assignmentId: String(r.assignment_id),
        assignmentTitle: String(r.assignment_title),
        studentId: String(r.student_id),
        studentName: String(r.student_name),
        studentEmail: String(r.student_email),
        attemptNumber: Number(r.attempt_number),
        status: String(r.status),
        startedAt: Number(r.started_at),
        submittedAt: r.submitted_at ? Number(r.submitted_at) : null,
        updatedAt: Number(r.updated_at),
        eventCount: Number(r.event_count || 0),
        pasteCount: Number(r.paste_count || 0),
        focusLossCount: Number(r.focus_loss_count || 0),
        typingEventCount: Number(r.typing_event_count || 0),
      })),
    });
  });

  app.get('/api/teacher/attempts/:attemptId', authenticate, requireApproved, requireRole('teacher', 'admin'), (req: AuthedRequest, res) => {
    const attemptId = String(req.params.attemptId);
    const attempt = db.prepare(`
      SELECT a.*, asg.teacher_id, asg.pdf_id, asg.title as assignment_title, asg.instructions, asg.due_date, asg.annotations_json,
             p.page_count as pdf_page_count, p.title as pdf_title,
             u.full_name as student_name, u.email as student_email
      FROM attempts a
      JOIN assignments asg ON asg.id = a.assignment_id
      JOIN pdfs p ON p.id = asg.pdf_id
      JOIN users u ON u.id = a.student_id
      WHERE a.id = ?
    `).get(attemptId);

    if (!attempt) {
      res.status(404).json({ error: 'Submission attempt not found.' });
      return;
    }
    if (req.user!.role !== 'admin' && String(attempt.teacher_id) !== req.user!.id) {
      res.status(403).json({ error: 'Not authorized to view this submission.' });
      return;
    }

    const siblingAttempts = db.prepare(`
      SELECT id, attempt_number, status, started_at, submitted_at, updated_at
      FROM attempts
      WHERE assignment_id = ? AND student_id = ?
      ORDER BY attempt_number ASC
    `).all(attempt.assignment_id, attempt.student_id);

    const events = db.prepare(`
      SELECT * FROM telemetry_events WHERE attempt_id = ? ORDER BY ts ASC
    `).all(attemptId);

    res.json({
      attempt: {
        id: String(attempt.id),
        assignmentId: String(attempt.assignment_id),
        assignmentTitle: String(attempt.assignment_title),
        instructions: String(attempt.instructions || ''),
        dueDate: attempt.due_date ? String(attempt.due_date) : null,
        pdfId: String(attempt.pdf_id),
        pdfTitle: String(attempt.pdf_title),
        pdfPageCount: Number(attempt.pdf_page_count),
        annotations: safeJsonParse(attempt.annotations_json, []),
        studentId: String(attempt.student_id),
        studentName: String(attempt.student_name),
        studentEmail: String(attempt.student_email),
        attemptNumber: Number(attempt.attempt_number),
        status: String(attempt.status),
        startedAt: Number(attempt.started_at),
        submittedAt: attempt.submitted_at ? Number(attempt.submitted_at) : null,
        updatedAt: Number(attempt.updated_at),
        boxes: safeJsonParse(attempt.boxes_json, []),
      },
      siblingAttempts: siblingAttempts.map((s) => ({
        id: String(s.id),
        attemptNumber: Number(s.attempt_number),
        status: String(s.status),
        startedAt: Number(s.started_at),
        submittedAt: s.submitted_at ? Number(s.submitted_at) : null,
        updatedAt: Number(s.updated_at),
      })),
      events: events.map((e) => ({
        id: String(e.id),
        attemptId: String(e.attempt_id),
        ts: Number(e.ts),
        type: String(e.type),
        page: e.page != null ? Number(e.page) : null,
        boxId: e.box_id ? String(e.box_id) : null,
        xPct: e.x_pct != null ? Number(e.x_pct) : null,
        yPct: e.y_pct != null ? Number(e.y_pct) : null,
        pointerType: e.pointer_type ? String(e.pointer_type) : null,
        inputType: e.input_type ? String(e.input_type) : null,
        lengthDelta: e.length_delta != null ? Number(e.length_delta) : null,
        textSnapshot: e.text_snapshot != null ? String(e.text_snapshot) : null,
        boxesSnapshot: e.boxes_snapshot_json ? safeJsonParse(e.boxes_snapshot_json, null) : null,
        meta: e.meta_json ? safeJsonParse(e.meta_json, null) : null,
      })),
    });
  });

  // ── Student Routes (minimal, zero telemetry UI leaks) ──
  app.get('/api/student/assignments', authenticate, requireApproved, requireRole('student'), (req: AuthedRequest, res) => {
    const rows = db.prepare(`
      SELECT a.id, a.teacher_id, a.title, a.instructions, a.due_date, a.assigned_all, a.created_at,
             p.page_count as pdf_page_count, u.full_name as teacher_name
      FROM assignments a
      JOIN pdfs p ON p.id = a.pdf_id
      JOIN users u ON u.id = a.teacher_id
      JOIN teacher_students ts ON ts.teacher_id = a.teacher_id AND ts.student_id = ?
      WHERE a.assigned_all = 1 OR EXISTS (
        SELECT 1 FROM assignment_students ast WHERE ast.assignment_id = a.id AND ast.student_id = ?
      )
      ORDER BY CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END, a.due_date ASC, a.created_at DESC
    `).all(req.user!.id, req.user!.id);

    const assignments = rows.map((r) => {
      const latest = db.prepare(`
        SELECT id, attempt_number, status, updated_at
        FROM attempts
        WHERE assignment_id = ? AND student_id = ?
        ORDER BY attempt_number DESC
        LIMIT 1
      `).get(r.id, req.user!.id);

      const submittedRow = db.prepare(`
        SELECT COUNT(*) as cnt FROM attempts
        WHERE assignment_id = ? AND student_id = ? AND status = 'submitted'
      `).get(r.id, req.user!.id);

      return {
        id: String(r.id),
        title: String(r.title),
        instructions: String(r.instructions || ''),
        dueDate: r.due_date ? String(r.due_date) : null,
        teacherName: String(r.teacher_name),
        pdfPageCount: Number(r.pdf_page_count),
        latestAttemptId: latest ? String(latest.id) : null,
        latestAttemptNumber: latest ? Number(latest.attempt_number) : 0,
        latestAttemptStatus: latest ? (String(latest.status) as 'in_progress' | 'submitted') : 'not_started',
        submittedCount: submittedRow ? Number(submittedRow.cnt) : 0,
        lastUpdatedAt: latest ? new Date(Number(latest.updated_at)).toISOString() : null,
      };
    });

    res.json({ assignments });
  });

  app.post('/api/student/assignments/:id/start', authenticate, requireApproved, requireRole('student'), (req: AuthedRequest, res) => {
    const assignmentId = String(req.params.id);
    const revise = Boolean(req.body?.revise || req.query.revise === '1');
    const asg = db.prepare('SELECT * FROM assignments WHERE id = ?').get(assignmentId);
    if (!asg || !canStudentAccessAssignment(req.user!.id, asg)) {
      res.status(404).json({ error: 'Assignment not found.' });
      return;
    }

    if (!revise) {
      const activeAttempt = db.prepare(`
        SELECT id FROM attempts
        WHERE assignment_id = ? AND student_id = ? AND status = 'in_progress'
        ORDER BY attempt_number DESC LIMIT 1
      `).get(assignmentId, req.user!.id);
      if (activeAttempt) {
        res.json({ attemptId: String(activeAttempt.id), resumed: true });
        return;
      }
    }

    const latestAttempt = db.prepare(`
      SELECT attempt_number, boxes_json FROM attempts
      WHERE assignment_id = ? AND student_id = ?
      ORDER BY attempt_number DESC LIMIT 1
    `).get(assignmentId, req.user!.id);

    const nextNumber = latestAttempt ? Number(latestAttempt.attempt_number) + 1 : 1;
    const carryBoxes = revise && latestAttempt ? safeJsonParse(latestAttempt.boxes_json, []) : [];
    const now = Date.now();
    const attemptId = generateId();

    db.prepare(`
      INSERT INTO attempts (id, assignment_id, student_id, attempt_number, status, started_at, submitted_at, updated_at, boxes_json)
      VALUES (?, ?, ?, ?, 'in_progress', ?, NULL, ?, ?)
    `).run(attemptId, assignmentId, req.user!.id, nextNumber, now, now, JSON.stringify(carryBoxes));

    insertTelemetryBatch(attemptId, [
      {
        ts: now,
        type: 'session_start',
        page: 1,
        boxesSnapshot: carryBoxes,
      },
    ]);

    res.status(201).json({ attemptId, attemptNumber: nextNumber, resumed: false });
  });

  app.get('/api/student/attempts/:attemptId', authenticate, requireApproved, requireRole('student'), (req: AuthedRequest, res) => {
    const attemptId = String(req.params.attemptId);
    const row = db.prepare(`
      SELECT a.*, asg.pdf_id, asg.title as assignment_title, asg.instructions, asg.due_date, asg.annotations_json,
             p.page_count as pdf_page_count, u.full_name as teacher_name
      FROM attempts a
      JOIN assignments asg ON asg.id = a.assignment_id
      JOIN pdfs p ON p.id = asg.pdf_id
      JOIN users u ON u.id = asg.teacher_id
      WHERE a.id = ?
    `).get(attemptId);

    if (!row || String(row.student_id) !== req.user!.id) {
      res.status(404).json({ error: 'Assignment session not found.' });
      return;
    }

    const attempts = db.prepare(`
      SELECT id, attempt_number, status, started_at, submitted_at, updated_at
      FROM attempts
      WHERE assignment_id = ? AND student_id = ?
      ORDER BY attempt_number DESC
    `).all(row.assignment_id, req.user!.id);

    res.json({
      attempt: {
        id: String(row.id),
        assignmentId: String(row.assignment_id),
        assignmentTitle: String(row.assignment_title),
        instructions: String(row.instructions || ''),
        dueDate: row.due_date ? String(row.due_date) : null,
        teacherName: String(row.teacher_name),
        pdfId: String(row.pdf_id),
        pdfPageCount: Number(row.pdf_page_count),
        annotations: safeJsonParse(row.annotations_json, []),
        attemptNumber: Number(row.attempt_number),
        status: String(row.status),
        startedAt: Number(row.started_at),
        submittedAt: row.submitted_at ? Number(row.submitted_at) : null,
        updatedAt: Number(row.updated_at),
        boxes: safeJsonParse(row.boxes_json, []),
      },
      history: attempts.map((at) => ({
        id: String(at.id),
        attemptNumber: Number(at.attempt_number),
        status: String(at.status),
        startedAt: Number(at.started_at),
        submittedAt: at.submitted_at ? Number(at.submitted_at) : null,
        updatedAt: Number(at.updated_at),
      })),
    });
  });

  app.put('/api/student/attempts/:attemptId/save', authenticate, requireApproved, requireRole('student'), (req: AuthedRequest, res) => {
    const attemptId = String(req.params.attemptId);
    const row = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
    if (!row || String(row.student_id) !== req.user!.id) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }
    if (String(row.status) === 'submitted') {
      res.status(409).json({ error: 'Submitted attempts are locked. Start a revision to make changes.' });
      return;
    }
    const boxes = Array.isArray(req.body?.boxes) ? req.body.boxes.slice(0, 120) : [];
    const now = Date.now();
    db.prepare('UPDATE attempts SET boxes_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(boxes),
      now,
      attemptId
    );
    insertTelemetryBatch(attemptId, [
      { ts: now, type: 'session_save', boxesSnapshot: boxes },
    ]);
    res.json({ ok: true, updatedAt: now });
  });

  app.post('/api/student/attempts/:attemptId/submit', authenticate, requireApproved, requireRole('student'), (req: AuthedRequest, res) => {
    const attemptId = String(req.params.attemptId);
    const row = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
    if (!row || String(row.student_id) !== req.user!.id) {
      res.status(404).json({ error: 'Attempt not found.' });
      return;
    }
    if (String(row.status) === 'submitted') {
      res.status(409).json({ error: 'This attempt has already been submitted.' });
      return;
    }
    const boxes = Array.isArray(req.body?.boxes) ? req.body.boxes.slice(0, 120) : safeJsonParse(row.boxes_json, []);
    const now = Date.now();
    db.prepare("UPDATE attempts SET boxes_json = ?, status = 'submitted', submitted_at = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(boxes),
      now,
      now,
      attemptId
    );
    insertTelemetryBatch(attemptId, [
      { ts: now, type: 'session_submit', boxesSnapshot: boxes },
    ]);
    res.json({ ok: true, submittedAt: now });
  });

  // ── Telemetry Ingestion (batch & sendBeacon) ──
  app.post('/api/telemetry/batch', authenticate, requireApproved, (req: AuthedRequest, res) => {
    const attemptId = String(req.body?.attemptId || '');
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    if (!attemptId || events.length === 0) {
      res.json({ ok: true, inserted: 0 });
      return;
    }
    const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
    if (!attempt || String(attempt.student_id) !== req.user!.id) {
      res.status(403).json({ error: 'Not authorized for this attempt.' });
      return;
    }
    const inserted = insertTelemetryBatch(attemptId, events);
    db.prepare('UPDATE attempts SET updated_at = ? WHERE id = ?').run(Date.now(), attemptId);
    res.json({ ok: true, inserted });
  });

  app.post('/api/telemetry/beacon', (req, res) => {
    try {
      const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const attemptId = String(payload?.attemptId || '');
      const events = Array.isArray(payload?.events) ? payload.events : [];
      if (!attemptId || events.length === 0) {
        res.status(204).end();
        return;
      }

      const rawToken = typeof payload?.token === 'string' && payload.token
        ? payload.token
        : parseCookieHeader(req.headers.cookie)[SESSION_COOKIE_NAME] || null;
      const found = getUserFromToken(rawToken);
      if (!found || found.user.status !== 'approved') {
        res.status(401).end();
        return;
      }

      const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
      if (!attempt || String(attempt.student_id) !== found.user.id) {
        res.status(403).end();
        return;
      }

      insertTelemetryBatch(attemptId, events);
      if (Array.isArray(payload?.boxes) && String(attempt.status) === 'in_progress') {
        db.prepare('UPDATE attempts SET boxes_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(payload.boxes.slice(0, 120)),
          Date.now(),
          attemptId
        );
      } else {
        db.prepare('UPDATE attempts SET updated_at = ? WHERE id = ?').run(Date.now(), attemptId);
      }
      res.status(204).end();
    } catch {
      res.status(400).end();
    }
  });

  // ── Vite dev middleware vs static production build ──
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && fs.existsSync(path.resolve('dist/index.html'))) {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve('dist/index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FolioDesk server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FolioDesk server:', err);
  process.exit(1);
});
