import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultTemplate, getTemplate, listTemplates, normalizeTemplate, resolveTemplate, saveTemplate } from '../lib/template.js';

test('内置标准巡店模板结构完整', () => {
  const template = normalizeTemplate(defaultTemplate());
  assert.equal(template.id, 'store-standard');
  assert.equal(template.items.length, 6);
  for (const item of template.items) {
    assert.ok(item.name);
    assert.ok(item.requirement);
    assert.equal(typeof item.photoCount, 'number');
  }
});

test('保存模板、按 id 更新并可重复读取', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-template-'));
  const first = saveTemplate(dataDir, null, { preset: true });
  assert.equal(first.created, true);
  assert.equal(first.total, 1);

  const updated = saveTemplate(dataDir, {
    id: 'store-standard',
    name: '标准巡店表（改）',
    items: [{ id: 'a', name: '门头招牌', category: '门店形象', requirement: '拍摄门头', photoCount: 2 }],
  });
  assert.equal(updated.created, false);
  assert.equal(updated.template.items[0].photoCount, 2);
  assert.equal(listTemplates(dataDir).length, 1);
  assert.equal(getTemplate(dataDir, 'store-standard').name, '标准巡店表（改）');
});

test('模板校验：缺检查项、缺名称、检查项 id 重复都会报错', () => {
  assert.throws(() => normalizeTemplate({ name: '空模板', items: [] }), /至少需要 1 个检查项/);
  assert.throws(() => normalizeTemplate({ items: [{ name: 'x' }] }), /缺少 name/);
  assert.throws(
    () => normalizeTemplate({ name: '重复', items: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] }),
    /检查项 id 重复/,
  );
});

test('多个模板时必须指定 templateId', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-template-multi-'));
  saveTemplate(dataDir, { id: 't1', name: '模板一', items: [{ id: 'a', name: 'A' }] });
  saveTemplate(dataDir, { id: 't2', name: '模板二', items: [{ id: 'b', name: 'B' }] });
  assert.throws(() => resolveTemplate(dataDir, ''), /请用 templateId 指定/);
  assert.equal(resolveTemplate(dataDir, 't2').name, '模板二');
});
