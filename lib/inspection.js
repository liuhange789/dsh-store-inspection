import fs from 'node:fs';
import path from 'node:path';
import {
  addDays,
  ensureDir,
  fail,
  hashFile,
  hashId,
  localDateStamp,
  nowIso,
  resolveDataDir,
  toPosix,
} from './util.js';
import { loadSession, saveSession, sessionFile } from './store.js';
import { resolveTemplate } from './template.js';

export const RESULT_LABELS = { pending: '待检查', pass: '合格', fail: '有问题', na: '不适用' };
export const SEVERITY_LABELS = { critical: '严重', major: '主要', minor: '一般' };
export const ISSUE_STATUS_LABELS = { open: '待整改', done: '已完成', canceled: '已取消' };

function makeSessionId(date, dataDir) {
  const stamp = String(date).replace(/-/g, '');
  let seq = 1;
  while (fs.existsSync(sessionFile(dataDir, `INSP-${stamp}-${String(seq).padStart(3, '0')}`))) seq += 1;
  return `INSP-${stamp}-${String(seq).padStart(3, '0')}`;
}

export function startInspection(dataDir, args = {}, config) {
  const storeName = String(args.storeName || args.store || '').trim();
  if (!storeName) throw fail('STORE_REQUIRED', '请提供 storeName（门店名称）');
  const template = resolveTemplate(dataDir, args.templateId);
  const date = args.date || localDateStamp();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail('DATE_INVALID', 'date 必须是 YYYY-MM-DD');
  const id = makeSessionId(date, dataDir);
  const session = {
    id,
    storeName,
    storeCode: String(args.storeCode || '').trim(),
    storeManager: String(args.storeManager || '').trim(),
    inspector: String(args.inspector || '').trim(),
    date,
    note: String(args.note || '').trim(),
    templateId: template.id,
    templateName: template.name,
    status: 'in_progress',
    items: template.items.map((item) => ({
      itemId: item.id,
      name: item.name,
      category: item.category,
      requirement: item.requirement,
      photoCount: item.photoCount,
      defaultOwner: item.defaultOwner,
      defaultDueDays: item.defaultDueDays,
      result: 'pending',
      note: '',
      photoMissing: false,
      photos: [],
      checkedAt: null,
    })),
    issues: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
    completedAt: null,
  };
  saveSession(dataDir, session);
  return session;
}

function ensureSession(dataDir, sessionId) {
  if (!sessionId) throw fail('SESSION_REQUIRED', '请提供 sessionId');
  const session = loadSession(dataDir, sessionId);
  if (!session) throw fail('SESSION_NOT_FOUND', `没有找到巡店记录：${sessionId}`);
  return session;
}

function ensureItem(session, itemId) {
  if (!itemId) throw fail('ITEM_REQUIRED', '请提供 itemId');
  const item = session.items.find((row) => row.itemId === itemId);
  if (!item) throw fail('ITEM_NOT_FOUND', `巡店表里没有检查项：${itemId}`);
  return item;
}

function refreshStatus(session) {
  const allMarked = session.items.every((item) => item.result !== 'pending');
  session.status = allMarked ? 'completed' : 'in_progress';
  session.completedAt = allMarked ? nowIso() : null;
  session.updatedAt = nowIso();
  return session;
}

export function uploadPhotos(dataDir, sessionId, itemId, files, config) {
  const session = ensureSession(dataDir, sessionId);
  const item = ensureItem(session, itemId);
  const input = Array.isArray(files) ? files : [files];
  const list = input.flat().filter(Boolean).map((file) => path.resolve(String(file)));
  if (!list.length) throw fail('FILES_REQUIRED', '请提供要上传的照片路径');

  const existingHashes = new Set(session.items.flatMap((row) => row.photos.map((photo) => photo.hash)));
  const maxPhotos = Number(config.inspection.maxPhotosPerItem) || 9;
  const allowed = new Set(config.inspection.photoExtensions);
  const added = [];
  const duplicates = [];
  const skipped = [];

  for (const file of list) {
    if (!fs.existsSync(file)) {
      skipped.push({ file, reason: '文件不存在' });
      continue;
    }
    const ext = path.extname(file).toLowerCase();
    if (!allowed.has(ext)) {
      skipped.push({ file: path.basename(file), reason: `不是支持的图片格式（${[...allowed].join(' / ')}）` });
      continue;
    }
    if (item.photos.length >= maxPhotos) {
      skipped.push({ file: path.basename(file), reason: `单个检查项最多 ${maxPhotos} 张照片` });
      continue;
    }
    const hash = hashFile(file);
    if (existingHashes.has(hash)) {
      duplicates.push({ file: path.basename(file), hash });
      continue;
    }
    const relativePath = toPosix(path.join('photos', session.id, `${hash.slice(0, 16)}${ext}`));
    const target = path.join(resolveDataDir(dataDir), relativePath);
    ensureDir(path.dirname(target));
    fs.copyFileSync(file, target);
    const photo = {
      id: `PH-${hash.slice(0, 8)}`,
      fileName: path.basename(file),
      hash,
      size: fs.statSync(file).size,
      relativePath,
      uploadedAt: nowIso(),
    };
    item.photos.push(photo);
    existingHashes.add(hash);
    added.push(photo);
  }
  refreshStatus(session);
  saveSession(dataDir, session);
  return { session, item, added, duplicates, skipped };
}

function normalizeIssueInputs(raw, item, note) {
  const source = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const rows = source
    .map((entry) => (typeof entry === 'string' ? { title: entry } : entry))
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => ({ title: String(entry.title || entry.name || '').trim(), severity: String(entry.severity || '').trim(), owner: String(entry.owner || '').trim(), dueDate: String(entry.dueDate || '').trim(), note: String(entry.note || '').trim() }))
    .filter((entry) => entry.title);
  if (!rows.length && note) rows.push({ title: note, severity: '', owner: '', dueDate: '', note: '' });
  if (!rows.length) rows.push({ title: `${item.name}未通过`, severity: '', owner: '', dueDate: '', note: '' });
  return rows;
}

function nextIssueId(session) {
  let seq = session.issues.length + 1;
  let id = `ISS-${String(seq).padStart(3, '0')}`;
  while (session.issues.some((issue) => issue.id === id)) {
    seq += 1;
    id = `ISS-${String(seq).padStart(3, '0')}`;
  }
  return id;
}

function createIssue(session, item, input, config, source) {
  const severity = ['critical', 'major', 'minor'].includes(input.severity) ? input.severity : 'major';
  const dueDays = Number(item.defaultDueDays || config.inspection.defaultDueDays) || 3;
  const owner = input.owner || item.defaultOwner || session.storeManager || config.inspection.defaultOwner || '店长';
  return {
    id: nextIssueId(session),
    itemId: item.itemId,
    itemName: item.name,
    category: item.category,
    title: input.title,
    severity,
    owner,
    dueDate: input.dueDate || addDays(session.date, dueDays),
    status: 'open',
    note: input.note || '',
    source,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    completedAt: null,
  };
}

export function markItem(dataDir, sessionId, itemId, args = {}, config) {
  const session = ensureSession(dataDir, sessionId);
  const item = ensureItem(session, itemId);
  const result = String(args.result || '');
  if (!['pending', 'pass', 'fail', 'na'].includes(result)) {
    throw fail('RESULT_INVALID', 'result 只支持 pending / pass / fail / na');
  }
  const note = String(args.note || '').trim();
  const warnings = [];

  // 重新标记时移除该检查项上次自动生成的问题，手动补充的问题保留
  session.issues = session.issues.filter((issue) => !(issue.itemId === item.itemId && issue.source === 'inspection'));
  const created = [];
  if (result === 'fail') {
    for (const input of normalizeIssueInputs(args.issues, item, note)) {
      const issue = createIssue(session, item, input, config, 'inspection');
      session.issues.push(issue);
      created.push(issue);
    }
  }
  item.result = result;
  item.note = note;
  item.checkedAt = nowIso();
  const required = Number(item.photoCount || 0);
  item.photoMissing = result !== 'na' && item.photos.length < required;
  if (item.photoMissing) {
    warnings.push({
      code: 'PHOTO_SHORTAGE',
      message: `「${item.name}」要求 ${required} 张照片，当前只有 ${item.photos.length} 张`,
    });
  }
  refreshStatus(session);
  saveSession(dataDir, session);
  return { session, item, issues: created, warnings };
}

export function addIssue(dataDir, sessionId, args = {}, config) {
  const session = ensureSession(dataDir, sessionId);
  const item = ensureItem(session, args.itemId);
  const title = String(args.title || args.issue || '').trim();
  if (!title) throw fail('ISSUE_TITLE_REQUIRED', '请提供问题描述 title');
  const issue = createIssue(
    session,
    item,
    {
      title,
      severity: String(args.severity || ''),
      owner: String(args.owner || ''),
      dueDate: String(args.dueDate || ''),
      note: String(args.note || ''),
    },
    config,
    'manual',
  );
  session.issues.push(issue);
  refreshStatus(session);
  saveSession(dataDir, session);
  return { session, issue };
}

export function updateTask(dataDir, sessionId, issueId, args = {}) {
  const session = ensureSession(dataDir, sessionId);
  const issue = session.issues.find((row) => row.id === issueId);
  if (!issue) throw fail('ISSUE_NOT_FOUND', `没有找到整改任务：${issueId}`);
  if (args.status !== undefined) {
    if (!['open', 'done', 'canceled'].includes(args.status)) {
      throw fail('STATUS_INVALID', 'status 只支持 open / done / canceled');
    }
    issue.status = args.status;
    issue.completedAt = args.status === 'done' ? nowIso() : null;
  }
  if (args.owner !== undefined) issue.owner = String(args.owner || '').trim();
  if (args.dueDate !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(args.dueDate))) throw fail('DATE_INVALID', 'dueDate 必须是 YYYY-MM-DD');
    issue.dueDate = String(args.dueDate);
  }
  if (args.note !== undefined) issue.note = String(args.note || '').trim();
  issue.updatedAt = nowIso();
  refreshStatus(session);
  saveSession(dataDir, session);
  return { session, issue };
}

export function getSession(dataDir, sessionId) {
  return ensureSession(dataDir, sessionId);
}

export function sessionSummary(session) {
  const checked = session.items.filter((item) => item.result !== 'pending');
  return {
    id: session.id,
    storeName: session.storeName,
    storeCode: session.storeCode,
    date: session.date,
    inspector: session.inspector,
    templateId: session.templateId,
    status: session.status,
    items: session.items.length,
    checked: checked.length,
    passed: session.items.filter((item) => item.result === 'pass').length,
    failed: session.items.filter((item) => item.result === 'fail').length,
    photoMissing: session.items.filter((item) => item.photoMissing).length,
    photos: session.items.reduce((sum, item) => sum + item.photos.length, 0),
    issues: session.issues.length,
    openIssues: session.issues.filter((issue) => issue.status === 'open').length,
  };
}

export function publicSession(session, dataDir) {
  const base = resolveDataDir(dataDir);
  return {
    ...session,
    items: session.items.map((item) => ({
      ...item,
      photos: item.photos.map((photo) => ({
        ...photo,
        absolutePath: path.join(base, photo.relativePath),
      })),
    })),
    photoDir: path.join(base, 'photos', session.id),
  };
}
