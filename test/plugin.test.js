import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { apply } from '../lib/index.js';
import { fixture } from './helpers/seed.js';

function createContext() {
  const tools = [];
  return { tools, ctx: { tools: { register(tool) { tools.push(tool); } } } };
}

test('插件注册 10 个工具', () => {
  const { ctx, tools } = createContext();
  apply(ctx, {});
  assert.deepEqual(tools.map((tool) => tool.name), [
    'inspect_template_save',
    'inspect_template_list',
    'inspect_start',
    'inspect_upload_photos',
    'inspect_mark_item',
    'inspect_issue_add',
    'inspect_task_update',
    'inspect_get',
    'inspect_report',
    'inspect_config',
  ]);
});

test('模板 → 开始巡店 → 上传照片 → 标记问题 → 整改 → 报告 全链路', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-e2e-'));
  const { ctx, tools } = createContext();
  apply(ctx, { dataDir });
  const call = (name, args) => tools.find((tool) => tool.name === name).execute(args);

  const saved = await call('inspect_template_save', { preset: 'standard' });
  assert.equal(saved.ok, true, JSON.stringify(saved.error));
  assert.equal(saved.template.items.length, 6);

  const started = await call('inspect_start', {
    storeName: '城西便利店',
    storeCode: 'S-001',
    storeManager: '王店长',
    inspector: '李督导',
    date: '2026-12-07',
  });
  assert.equal(started.ok, true, JSON.stringify(started.error));
  assert.equal(started.session.items.length, 6);
  const sessionId = started.session.id;

  const duplicate = path.join(dataDir, 'copy-of-a.png');
  fs.copyFileSync(fixture('photo-a.png'), duplicate);
  const uploaded = await call('inspect_upload_photos', {
    sessionId,
    itemId: 'cold-storage',
    files: [fixture('photo-a.png'), duplicate],
  });
  assert.equal(uploaded.ok, true, JSON.stringify(uploaded.error));
  assert.equal(uploaded.added.length, 1);
  assert.equal(uploaded.duplicates.length, 1);

  const failed = await call('inspect_mark_item', {
    sessionId,
    itemId: 'cold-storage',
    result: 'fail',
    issues: ['冷藏柜温度显示缺失'],
  });
  assert.equal(failed.ok, true, JSON.stringify(failed.error));
  assert.equal(failed.issues.length, 1);
  assert.equal(failed.issues[0].owner, '王店长');
  assert.equal(failed.issues[0].dueDate, '2026-12-10');

  const warned = await call('inspect_mark_item', { sessionId, itemId: 'expiry', result: 'pass' });
  assert.equal(warned.ok, true);
  assert.equal(warned.warnings[0].code, 'PHOTO_SHORTAGE');

  const added = await call('inspect_issue_add', {
    sessionId,
    itemId: 'checkout',
    title: '收款码缺失',
    owner: '张收银',
    dueDate: '2026-12-09',
  });
  assert.equal(added.ok, true, JSON.stringify(added.error));

  const done = await call('inspect_task_update', {
    sessionId,
    issueId: failed.issues[0].id,
    status: 'done',
    note: '已更换温度显示面板',
  });
  assert.equal(done.ok, true);
  assert.equal(done.issue.status, 'done');

  for (const itemId of ['price-tag', 'fire-exit', 'checkout', 'staff']) {
    const marked = await call('inspect_mark_item', { sessionId, itemId, result: 'pass' });
    assert.equal(marked.ok, true, `${itemId}: ${JSON.stringify(marked.error)}`);
  }

  const got = await call('inspect_get', { sessionId });
  assert.equal(got.ok, true);
  assert.equal(got.session.status, 'completed');
  assert.equal(got.session.issues.length, 2);

  const outDir = path.join(dataDir, 'reports');
  const report = await call('inspect_report', { sessionId, outDir });
  assert.equal(report.ok, true, JSON.stringify(report.error));
  assert.ok(fs.existsSync(report.files.markdownFile));
  assert.ok(fs.existsSync(report.files.htmlFile));
  const html = fs.readFileSync(report.files.htmlFile, 'utf8');
  assert.match(html, /城西便利店/);
  assert.match(html, /冷藏柜温度显示缺失/);
  assert.ok(html.includes('data:image/png;base64,'));

  const config = await call('inspect_config', { action: 'set', patch: { inspection: { defaultDueDays: 7 } } });
  assert.equal(config.ok, true);
  assert.equal(config.config.inspection.defaultDueDays, 7);

  const list = await call('inspect_get', {});
  assert.equal(list.ok, true);
  assert.equal(list.sessions.length, 1);
});

test('缺少门店名、未知记录、非图片文件都有明确反馈', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-errors-'));
  const { ctx, tools } = createContext();
  apply(ctx, { dataDir });
  const call = (name, args) => tools.find((tool) => tool.name === name).execute(args);

  const noStore = await call('inspect_start', {});
  assert.equal(noStore.ok, false);
  assert.equal(noStore.error.code, 'STORE_REQUIRED');

  await call('inspect_template_save', { preset: 'standard' });
  const started = await call('inspect_start', { storeName: '城南店', date: '2026-12-07' });
  const textFile = path.join(dataDir, 'note.txt');
  fs.writeFileSync(textFile, 'not an image');
  const skipped = await call('inspect_upload_photos', {
    sessionId: started.session.id,
    itemId: 'cold-storage',
    files: [textFile],
  });
  assert.equal(skipped.ok, true);
  assert.equal(skipped.added.length, 0);
  assert.equal(skipped.skipped.length, 1);

  const missing = await call('inspect_report', { sessionId: 'INSP-404' });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, 'SESSION_NOT_FOUND');
});
