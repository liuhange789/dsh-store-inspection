import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG } from '../lib/config.js';
import {
  addIssue,
  getSession,
  markItem,
  sessionSummary,
  startInspection,
  updateTask,
  uploadPhotos,
} from '../lib/inspection.js';
import { listSessions } from '../lib/store.js';
import { saveTemplate } from '../lib/template.js';
import { copyFixture, fixture, seedSession } from './helpers/seed.js';

function newDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-inspection-'));
}

test('开始巡店会按模板生成待检查项', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(dataDir, { storeName: '城西店', storeManager: '王店长', date: '2026-12-07' }, DEFAULT_CONFIG);
  assert.equal(session.storeName, '城西店');
  assert.equal(session.status, 'in_progress');
  assert.equal(session.items.length, 6);
  assert.equal(session.items[0].itemId, 'cold-storage');
  assert.ok(session.items.every((item) => item.result === 'pending'));
  assert.deepEqual(listSessions(dataDir).map((row) => row.id), [session.id]);
});

test('照片按检查项归档并按哈希去重', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(dataDir, { storeName: '城西店', date: '2026-12-07' }, DEFAULT_CONFIG);
  const first = uploadPhotos(dataDir, session.id, 'cold-storage', [fixture('photo-a.png'), fixture('photo-b.png')], DEFAULT_CONFIG);
  assert.equal(first.added.length, 2);
  assert.equal(first.item.photos.length, 2);
  for (const photo of first.added) {
    assert.ok(fs.existsSync(path.join(dataDir, photo.relativePath)), photo.relativePath);
    assert.match(photo.relativePath, new RegExp(`^photos/${session.id}/[a-f0-9]{16}\\.png$`));
  }

  const duplicate = copyFixture('photo-a.png', path.join(dataDir, 'another-name.png'));
  const second = uploadPhotos(dataDir, session.id, 'cold-storage', [duplicate], DEFAULT_CONFIG);
  assert.equal(second.added.length, 0);
  assert.equal(second.duplicates.length, 1);
  assert.equal(second.item.photos.length, 2);
});

test('标记有问题自动生成整改任务，默认责任人和截止日期生效', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(
    dataDir,
    { storeName: '城西店', storeManager: '王店长', date: '2026-12-07' },
    DEFAULT_CONFIG,
  );
  uploadPhotos(dataDir, session.id, 'cold-storage', [fixture('photo-a.png')], DEFAULT_CONFIG);
  const marked = markItem(
    dataDir,
    session.id,
    'cold-storage',
    { result: 'fail', issues: [{ title: '冷藏柜温度显示缺失', severity: 'critical' }] },
    DEFAULT_CONFIG,
  );
  assert.equal(marked.issues.length, 1);
  const issue = marked.issues[0];
  assert.equal(issue.owner, '王店长');
  assert.equal(issue.dueDate, '2026-12-10');
  assert.equal(issue.severity, 'critical');
  assert.equal(issue.status, 'open');
  assert.equal(marked.item.photoMissing, false);
  assert.equal(marked.session.issues.length, 1);
});

test('照片不足会给出提醒，pass/na 不生成任务', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(dataDir, { storeName: '城西店', date: '2026-12-07' }, DEFAULT_CONFIG);
  const marked = markItem(dataDir, session.id, 'expiry', { result: 'pass' }, DEFAULT_CONFIG);
  assert.equal(marked.warnings.length, 1);
  assert.equal(marked.warnings[0].code, 'PHOTO_SHORTAGE');
  assert.equal(marked.item.photoMissing, true);
  assert.equal(marked.session.issues.length, 0);

  const na = markItem(dataDir, session.id, 'staff', { result: 'na' }, DEFAULT_CONFIG);
  assert.equal(na.item.photoMissing, false);
  assert.equal(na.warnings.length, 0);
});

test('重新标记为合格会清掉该项自动任务，但保留手动补充的问题', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(dataDir, { storeName: '城西店', storeManager: '王店长', date: '2026-12-07' }, DEFAULT_CONFIG);
  markItem(dataDir, session.id, 'cold-storage', { result: 'fail', issues: ['温度显示缺失'] }, DEFAULT_CONFIG);
  addIssue(dataDir, session.id, { itemId: 'cold-storage', title: '柜门密封条破损' }, DEFAULT_CONFIG);
  const sessionBefore = getSession(dataDir, session.id);
  assert.equal(sessionBefore.issues.length, 2);

  markItem(dataDir, session.id, 'cold-storage', { result: 'pass' }, DEFAULT_CONFIG);
  const sessionAfter = getSession(dataDir, session.id);
  assert.equal(sessionAfter.issues.length, 1);
  assert.equal(sessionAfter.issues[0].title, '柜门密封条破损');
  assert.equal(sessionAfter.issues[0].source, 'manual');
});

test('全部检查项标记后巡店状态变为已完成，任务可更新', () => {
  const dataDir = newDataDir();
  const session = seedSession(dataDir);
  for (const itemId of ['price-tag', 'fire-exit', 'checkout', 'staff']) {
    markItem(dataDir, session.id, itemId, { result: 'pass' }, DEFAULT_CONFIG);
  }
  const updated = getSession(dataDir, session.id);
  assert.equal(updated.status, 'completed');
  assert.ok(updated.completedAt);

  const task = updateTask(
    dataDir,
    session.id,
    'ISS-001',
    { status: 'done', owner: '李店长', note: '已更换温度显示面板' },
    DEFAULT_CONFIG,
  );
  assert.equal(task.issue.status, 'done');
  assert.equal(task.issue.owner, '李店长');
  assert.ok(task.issue.completedAt);
  assert.equal(sessionSummary(task.session).openIssues, 1);
});

test('未知巡店记录、未知检查项与非法结果都返回明确错误', () => {
  const dataDir = newDataDir();
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(dataDir, { storeName: '城西店', date: '2026-12-07' }, DEFAULT_CONFIG);
  assert.throws(() => getSession(dataDir, 'INSP-NOPE'), /没有找到巡店记录/);
  assert.throws(() => markItem(dataDir, session.id, 'nope', { result: 'pass' }, DEFAULT_CONFIG), /没有检查项/);
  assert.throws(() => markItem(dataDir, session.id, 'expiry', { result: 'ok' }, DEFAULT_CONFIG), /result 只支持/);
  assert.throws(() => updateTask(dataDir, session.id, 'ISS-999', { status: 'done' }, DEFAULT_CONFIG), /没有找到整改任务/);
});
