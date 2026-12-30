import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { DatabaseSync } from 'node:sqlite';
import { generateId, hashPassword } from './security.ts';

export async function generateCalculusWorksheetPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page1 = pdfDoc.addPage([612, 792]);
  const ink = rgb(0.08, 0.1, 0.15);
  const muted = rgb(0.4, 0.44, 0.5);
  const rule = rgb(0.84, 0.86, 0.9);
  const accent = rgb(0.11, 0.31, 0.85);

  // Header
  page1.drawText('AP Calculus AB  |  Problem Set 4', { x: 48, y: 740, size: 10, font: fontBold, color: accent });
  page1.drawText('Derivatives, Chain Rule & Tangent Lines', { x: 48, y: 716, size: 20, font: fontBold, color: ink });
  page1.drawText('Show all intermediate steps directly in the workspace below each problem.', { x: 48, y: 696, size: 10, font: fontRegular, color: muted });
  page1.drawLine({ start: { x: 48, y: 682 }, end: { x: 564, y: 682 }, thickness: 1, color: rule });

  // Name/Date line
  page1.drawText('Student Name: ___________________________', { x: 48, y: 658, size: 10, font: fontRegular, color: muted });
  page1.drawText('Period: _________', { x: 420, y: 658, size: 10, font: fontRegular, color: muted });

  // Problem 1
  page1.drawText('1.  Compute the derivative f\'(x) using the chain rule.', { x: 48, y: 616, size: 12, font: fontBold, color: ink });
  page1.drawText('f(x) = (3x^2 - 5x + 2)^4', { x: 68, y: 592, size: 12, font: fontRegular, color: ink });
  page1.drawRectangle({ x: 48, y: 452, width: 516, height: 124, borderColor: rule, borderWidth: 1, color: rgb(0.985, 0.988, 0.994) });
  page1.drawText('Work area — Problem 1', { x: 58, y: 562, size: 8, font: fontRegular, color: muted });

  // Problem 2
  page1.drawText('2.  Find the equation of the tangent line to the curve at x = 2.', { x: 48, y: 416, size: 12, font: fontBold, color: ink });
  page1.drawText('g(x) = sqrt(4x + 1)  +  x^2', { x: 68, y: 392, size: 12, font: fontRegular, color: ink });
  page1.drawRectangle({ x: 48, y: 252, width: 516, height: 124, borderColor: rule, borderWidth: 1, color: rgb(0.985, 0.988, 0.994) });
  page1.drawText('Work area — Problem 2', { x: 58, y: 362, size: 8, font: fontRegular, color: muted });

  // Problem 3
  page1.drawText('3.  Explain in two sentences what g\'(2) represents geometrically.', { x: 48, y: 216, size: 12, font: fontBold, color: ink });
  page1.drawRectangle({ x: 48, y: 78, width: 516, height: 124, borderColor: rule, borderWidth: 1, color: rgb(0.985, 0.988, 0.994) });
  page1.drawText('Written response — Problem 3', { x: 58, y: 188, size: 8, font: fontRegular, color: muted });

  page1.drawText('Page 1 of 2', { x: 512, y: 36, size: 9, font: fontRegular, color: muted });

  // Page 2
  const page2 = pdfDoc.addPage([612, 792]);
  page2.drawText('Problem Set 4 — Continued', { x: 48, y: 740, size: 11, font: fontBold, color: accent });
  page2.drawLine({ start: { x: 48, y: 728 }, end: { x: 564, y: 728 }, thickness: 1, color: rule });

  page2.drawText('4.  Implicit Differentiation', { x: 48, y: 696, size: 12, font: fontBold, color: ink });
  page2.drawText('Find dy/dx for the relation:   x^2 + xy + y^2 = 7   at the point (1, 2).', { x: 68, y: 672, size: 11, font: fontRegular, color: ink });
  page2.drawRectangle({ x: 48, y: 492, width: 516, height: 162, borderColor: rule, borderWidth: 1, color: rgb(0.985, 0.988, 0.994) });
  page2.drawText('Work area — Problem 4', { x: 58, y: 640, size: 8, font: fontRegular, color: muted });

  page2.drawText('5.  Related Rates Reflection', { x: 48, y: 452, size: 12, font: fontBold, color: ink });
  page2.drawText('A spherical balloon inflates at 12 cm^3/s. Find the rate of change of the radius', { x: 68, y: 430, size: 11, font: fontRegular, color: ink });
  page2.drawText('when r = 3 cm. Recall V = (4/3) * pi * r^3.', { x: 68, y: 414, size: 11, font: fontRegular, color: ink });
  page2.drawRectangle({ x: 48, y: 210, width: 516, height: 186, borderColor: rule, borderWidth: 1, color: rgb(0.985, 0.988, 0.994) });
  page2.drawText('Work area — Problem 5', { x: 58, y: 382, size: 8, font: fontRegular, color: muted });

  // Coordinate grid sketch in corner for visual richness
  const gx = 380;
  const gy = 76;
  const gw = 180;
  const gh = 105;
  page2.drawRectangle({ x: gx, y: gy, width: gw, height: gh, borderColor: rule, borderWidth: 1 });
  for (let i = 1; i < 6; i++) {
    page2.drawLine({ start: { x: gx + i * 30, y: gy }, end: { x: gx + i * 30, y: gy + gh }, thickness: 0.4, color: rule });
  }
  for (let j = 1; j < 4; j++) {
    page2.drawLine({ start: { x: gx, y: gy + j * 26 }, end: { x: gx + gw, y: gy + j * 26 }, thickness: 0.4, color: rule });
  }
  page2.drawLine({ start: { x: gx + 15, y: gy + 26 }, end: { x: gx + gw - 10, y: gy + 26 }, thickness: 1, color: muted });
  page2.drawLine({ start: { x: gx + 60, y: gy + 8 }, end: { x: gx + 60, y: gy + gh - 8 }, thickness: 1, color: muted });
  page2.drawText('Reference Grid', { x: gx + 8, y: gy + gh + 6, size: 8, font: fontRegular, color: muted });

  page2.drawText('Optional notes:', { x: 48, y: 176, size: 10, font: fontBold, color: muted });
  page2.drawText('Verify units on final rate answers and simplify radicals where possible.', { x: 48, y: 158, size: 9, font: fontRegular, color: muted });
  page2.drawText('Page 2 of 2', { x: 512, y: 36, size: 9, font: fontRegular, color: muted });

  return pdfDoc.save();
}

export async function ensureSampleWorkspaceForTeacher(
  db: DatabaseSync,
  uploadDir: string,
  teacherId: string
): Promise<void> {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM assignments WHERE teacher_id = ?').get(teacherId);
  if (existing && Number(existing.cnt) > 0) return;

  fs.mkdirSync(uploadDir, { recursive: true });
  const storageName = `sample-${generateId()}.pdf`;
  const pdfBytes = await generateCalculusWorksheetPdf();
  fs.writeFileSync(path.join(uploadDir, storageName), pdfBytes);

  const nowIso = new Date().toISOString();
  const pdfId = generateId();
  db.prepare(`
    INSERT INTO pdfs (id, teacher_id, title, original_name, storage_name, file_size, page_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    pdfId,
    teacherId,
    'AP Calculus Problem Set 4',
    'AP_Calculus_Problem_Set_4.pdf',
    storageName,
    pdfBytes.byteLength,
    2,
    nowIso
  );

  const annotations = [
    {
      id: generateId(),
      page: 1,
      kind: 'highlight',
      color: '#FEF08A',
      xPct: 10.5,
      yPct: 23.6,
      widthPct: 33.0,
      heightPct: 3.1,
    },
    {
      id: generateId(),
      page: 1,
      kind: 'circle',
      color: '#DC2626',
      xPct: 9.2,
      yPct: 48.2,
      widthPct: 38.0,
      heightPct: 4.4,
    },
    {
      id: generateId(),
      page: 1,
      kind: 'prompt',
      color: '#1D4ED8',
      xPct: 52.0,
      yPct: 23.0,
      widthPct: 38.0,
      heightPct: 5.5,
      text: 'Hint: identify outer power u^4 and inner u(x) first.',
    },
  ];

  const assignmentId = generateId();
  const due = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  db.prepare(`
    INSERT INTO assignments (id, teacher_id, pdf_id, title, instructions, due_date, annotations_json, assigned_all, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    assignmentId,
    teacherId,
    pdfId,
    'Problem Set 4: Chain Rule & Tangent Lines',
    'Complete problems 1–5 directly on the PDF. Place a text box in each shaded work area and explain your steps clearly.',
    due,
    JSON.stringify(annotations),
    nowIso,
    nowIso
  );

  // Create a realistic sample student submission with full telemetry timeline so teachers can immediately explore playback
  const sampleEmail = `maya.lin.sample@foliodesk.local`;
  let studentRow = db.prepare('SELECT id FROM users WHERE email = ?').get(sampleEmail);
  let studentId: string;
  if (!studentRow) {
    studentId = generateId();
    const unguessableHash = hashPassword(crypto.randomBytes(32).toString('hex'));
    db.prepare(`
      INSERT INTO users (id, email, full_name, password_hash, role, status, created_at, approved_at, is_sample)
      VALUES (?, ?, ?, ?, 'student', 'approved', ?, ?, 1)
    `).run(studentId, sampleEmail, 'Maya Lin (Sample)', unguessableHash, nowIso, nowIso);
  } else {
    studentId = String(studentRow.id);
  }

  db.prepare(`
    INSERT OR IGNORE INTO teacher_students (teacher_id, student_id, enrolled_at)
    VALUES (?, ?, ?)
  `).run(teacherId, studentId, nowIso);

  const attemptId = generateId();
  const baseTs = Date.now() - 18 * 60 * 1000; // 18 minutes ago
  const box1Id = 'box-p1';
  const box2Id = 'box-p2';
  const box3Id = 'box-p3';

  const finalBoxes = [
    {
      id: box1Id,
      page: 1,
      xPct: 10.5,
      yPct: 30.2,
      widthPct: 74,
      heightPct: 10.5,
      text: "Let u = 3x^2 - 5x + 2, so du/dx = 6x - 5.\nBy the chain rule: f'(x) = 4(3x^2 - 5x + 2)^3 * (6x - 5).",
      updatedAt: baseTs + 115000,
    },
    {
      id: box2Id,
      page: 1,
      xPct: 10.5,
      yPct: 55.2,
      widthPct: 74,
      heightPct: 10.5,
      text: "g(2) = sqrt(9) + 4 = 7.\ng'(x) = 2/sqrt(4x+1) + 2x  =>  g'(2) = 2/3 + 4 = 14/3.\nTangent line: y - 7 = (14/3)(x - 2).",
      updatedAt: baseTs + 245000,
    },
    {
      id: box3Id,
      page: 1,
      xPct: 10.5,
      yPct: 76.8,
      widthPct: 74,
      heightPct: 10,
      text: "Geometrically, g'(2) = 14/3 is the instantaneous slope of the curve at the point (2, 7). It equals the slope of the tangent line that just touches the graph at x = 2 without crossing it locally.",
      updatedAt: baseTs + 365000,
    },
  ];

  db.prepare(`
    INSERT INTO attempts (id, assignment_id, student_id, attempt_number, status, started_at, submitted_at, updated_at, boxes_json)
    VALUES (?, ?, ?, 1, 'submitted', ?, ?, ?, ?)
  `).run(attemptId, assignmentId, studentId, baseTs, baseTs + 390000, baseTs + 390000, JSON.stringify(finalBoxes));

  const insertEvent = db.prepare(`
    INSERT INTO telemetry_events (id, attempt_id, ts, type, page, box_id, x_pct, y_pct, pointer_type, input_type, length_delta, text_snapshot, boxes_snapshot_json, meta_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const addEv = (
    offsetMs: number,
    type: string,
    opts: {
      page?: number | null;
      boxId?: string | null;
      xPct?: number | null;
      yPct?: number | null;
      pointerType?: string | null;
      inputType?: string | null;
      lengthDelta?: number | null;
      textSnapshot?: string | null;
      boxesSnapshot?: unknown;
      meta?: Record<string, unknown> | null;
    } = {}
  ) => {
    insertEvent.run(
      generateId(),
      attemptId,
      baseTs + offsetMs,
      type,
      opts.page ?? null,
      opts.boxId ?? null,
      opts.xPct ?? null,
      opts.yPct ?? null,
      opts.pointerType ?? null,
      opts.inputType ?? null,
      opts.lengthDelta ?? null,
      opts.textSnapshot ?? null,
      opts.boxesSnapshot ? JSON.stringify(opts.boxesSnapshot) : null,
      opts.meta ? JSON.stringify(opts.meta) : null
    );
  };

  // Start session
  addEv(0, 'session_start', { page: 1 });
  addEv(4000, 'pointer_enter', { page: 1, xPct: 30, yPct: 18, pointerType: 'mouse' });
  addEv(11000, 'pointer_move', { page: 1, xPct: 24, yPct: 29, pointerType: 'mouse' });
  addEv(15000, 'pointer_down', { page: 1, xPct: 11, yPct: 29, pointerType: 'mouse' });
  addEv(15200, 'box_create', {
    page: 1,
    boxId: box1Id,
    xPct: 11,
    yPct: 29,
    meta: { widthPct: 68, heightPct: 11 },
    textSnapshot: '',
  });

  // Typing burst 1 (Problem 1)
  const b1Steps = [
    [22000, 'Let u = 3x^2 - 5x', 17],
    [25500, 'Let u = 3x^2 - 5x + 2, so du/dx = 6x - 5.', 24],
    [42000, "Let u = 3x^2 - 5x + 2, so du/dx = 6x - 5.\nBy the chain rule: ", 20],
    [46000, "Let u = 3x^2 - 5x + 2, so du/dx = 6x - 5.\nBy the chain rule: f'(x) = 4(3x^2 - 5x + 2)^3 * (6x - 5).", 35],
  ] as const;

  for (const [offset, txt, delta] of b1Steps) {
    addEv(offset - 300, 'keydown', { page: 1, boxId: box1Id });
    addEv(offset, 'input', { page: 1, boxId: box1Id, inputType: 'insertText', lengthDelta: delta });
    addEv(offset + 250, 'text_snapshot', { page: 1, boxId: box1Id, xPct: 11, yPct: 29, textSnapshot: txt });
  }

  // Idle pause while still in focus (60s -> 110s)
  addEv(82000, 'pointer_move', { page: 1, xPct: 48, yPct: 48, pointerType: 'mouse' });
  addEv(115000, 'session_save', { page: 1 });

  // Problem 2
  addEv(128000, 'pointer_down', { page: 1, xPct: 11, yPct: 54, pointerType: 'mouse' });
  addEv(128200, 'box_create', {
    page: 1,
    boxId: box2Id,
    xPct: 11,
    yPct: 54,
    meta: { widthPct: 68, heightPct: 11 },
    textSnapshot: '',
  });
  addEv(134000, 'input', { page: 1, boxId: box2Id, inputType: 'insertText', lengthDelta: 24 });
  addEv(134200, 'text_snapshot', { page: 1, boxId: box2Id, textSnapshot: 'g(2) = sqrt(9) + 4 = 7.' });
  addEv(138000, 'input', { page: 1, boxId: box2Id, inputType: 'insertText', lengthDelta: 52 });
  addEv(138300, 'text_snapshot', {
    page: 1,
    boxId: box2Id,
    textSnapshot: "g(2) = sqrt(9) + 4 = 7.\ng'(x) = 2/sqrt(4x+1) + 2x  =>  g'(2) = 2/3 + 4 = 14/3.",
  });

  // Tab switch away & return
  addEv(168000, 'window_blur', { page: 1 });
  addEv(168200, 'visibility_hidden', { page: 1 });
  addEv(218000, 'visibility_visible', { page: 1 });
  addEv(218300, 'window_focus', { page: 1 });

  // Finish problem 2
  addEv(236000, 'keydown', { page: 1, boxId: box2Id });
  addEv(240000, 'input', { page: 1, boxId: box2Id, inputType: 'insertText', lengthDelta: 34 });
  addEv(240300, 'text_snapshot', {
    page: 1,
    boxId: box2Id,
    textSnapshot: finalBoxes[1].text,
  });

  // Problem 3: student leaves briefly, returns, pastes explanation (without clipboard content recorded)
  addEv(272000, 'pointer_down', { page: 1, xPct: 11, yPct: 76, pointerType: 'mouse' });
  addEv(272200, 'box_create', {
    page: 1,
    boxId: box3Id,
    xPct: 11,
    yPct: 76,
    meta: { widthPct: 72, heightPct: 10 },
    textSnapshot: '',
  });
  addEv(286000, 'visibility_hidden', { page: 1 });
  addEv(322000, 'visibility_visible', { page: 1 });
  addEv(328000, 'paste', { page: 1, boxId: box3Id, xPct: 14, yPct: 79 });
  addEv(328100, 'input', { page: 1, boxId: box3Id, inputType: 'insertFromPaste', lengthDelta: 152 });
  addEv(328400, 'text_snapshot', {
    page: 1,
    boxId: box3Id,
    textSnapshot: "Geometrically, g'(2) = 14/3 is the instantaneous slope of the curve at the point (2, 7). It equals the slope of the tangent line that touches the graph.",
  });

  // Final edit before submit
  addEv(355000, 'keydown', { page: 1, boxId: box3Id });
  addEv(362000, 'input', { page: 1, boxId: box3Id, inputType: 'insertText', lengthDelta: 34 });
  addEv(362400, 'text_snapshot', {
    page: 1,
    boxId: box3Id,
    textSnapshot: finalBoxes[2].text,
  });
  addEv(388000, 'pointer_move', { page: 1, xPct: 86, yPct: 6, pointerType: 'mouse' });
  addEv(390000, 'session_submit', { page: 1, boxesSnapshot: finalBoxes });
}
