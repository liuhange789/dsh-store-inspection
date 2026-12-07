import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG } from '../lib/config.js';
import { buildHtml, buildMarkdown, exportReport } from '../lib/report.js';
import { seedSession } from './helpers/seed.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-store-report-'));
let session;

test.before(() => {
  session = seedSession(dataDir);
});

test('Markdown 报告包含概览、问题清单、检查项和照片存档', () => {
  const markdown = buildMarkdown(session, DEFAULT_CONFIG, { dataDir });
  assert.match(markdown, /^# 门店巡店报告 · 测试门店/m);
  assert.match(markdown, /## 概览/);
  assert.match(markdown, /## 问题与整改任务/);
  assert.match(markdown, /冷藏柜温度显示缺失/);
  assert.match(markdown, /收款码缺失/);
  assert.match(markdown, /## 检查项明细/);
  assert.match(markdown, /## 照片存档（共 2 张）/);
  assert.match(markdown, new RegExp(`photos/${session.id}/`));
  assert.match(markdown, /照片未达标项/);
});

test('HTML 报告内嵌照片，可直接转发和打印', () => {
  const html = buildHtml(session, DEFAULT_CONFIG, { dataDir });
  assert.match(html, /<!doctype html>/);
  assert.match(html, /@page \{ size: A4/);
  assert.match(html, /测试门店/);
  assert.match(html, /冷藏柜温度显示缺失/);
  assert.ok(html.includes('data:image/png;base64,'), '应内嵌照片');
});

test('关闭内嵌照片时 HTML 使用归档相对路径', () => {
  const config = { ...DEFAULT_CONFIG, report: { ...DEFAULT_CONFIG.report, embedPhotos: false } };
  const html = buildHtml(session, config, { dataDir });
  assert.ok(!html.includes('data:image/png;base64,'));
  assert.match(html, new RegExp(`photos/${session.id}/`));
});

test('导出报告生成 Markdown 与 HTML 文件', () => {
  const outDir = path.join(dataDir, 'reports');
  const exported = exportReport(dataDir, session, outDir, DEFAULT_CONFIG);
  assert.ok(fs.existsSync(exported.markdownFile));
  assert.ok(fs.existsSync(exported.htmlFile));
  assert.match(path.basename(exported.markdownFile), /门店巡店报告-测试门店-2026-12-07\.md/);
  assert.ok(exported.bytes.html > exported.bytes.markdown);
});
