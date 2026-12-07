import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, escapeHtml, formatBytes, localDateStamp, resolveDataDir, safeFileStem } from './util.js';
import { ISSUE_STATUS_LABELS, RESULT_LABELS, SEVERITY_LABELS, sessionSummary } from './inspection.js';

function mdCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, '<br>').trim();
}

function statusText(session) {
  return session.status === 'completed' ? '已完成' : '进行中';
}

function itemResult(item) {
  const label = RESULT_LABELS[item.result] || item.result;
  if (item.photoMissing) return `${label}（照片未达标）`;
  return label;
}

export function buildMarkdown(session, config, meta = {}) {
  const summary = sessionSummary(session);
  const lines = [];
  lines.push(`# ${config.report.title || '门店巡店报告'} · ${session.storeName}`);
  lines.push('');
  lines.push(`- 巡店日期：${session.date}`);
  lines.push(`- 巡店人：${session.inspector || '未填写'}`);
  lines.push(`- 门店负责人：${session.storeManager || '未填写'}`);
  lines.push(`- 巡店模板：${session.templateName}（${session.templateId}）`);
  lines.push(`- 记录编号：${session.id}`);
  lines.push(`- 状态：${statusText(session)}`);
  if (session.note) lines.push(`- 巡店备注：${session.note}`);
  lines.push('');

  lines.push('## 概览');
  lines.push('');
  lines.push('| 检查项 | 已检查 | 合格 | 有问题 | 照片未达标 | 照片数 |');
  lines.push('| ---: | ---: | ---: | ---: | ---: | ---: |');
  lines.push(`| ${summary.items} | ${summary.checked} | ${summary.passed} | ${summary.failed} | ${summary.photoMissing} | ${summary.photos} |`);
  lines.push('');
  const done = session.issues.filter((issue) => issue.status === 'done').length;
  lines.push(`整改任务：共 ${summary.issues} 条，待整改 ${summary.issues - done} 条，已完成 ${done} 条。`);
  lines.push('');

  lines.push('## 问题与整改任务');
  lines.push('');
  if (!session.issues.length) {
    lines.push('_本次巡店未记录问题。_');
  } else {
    lines.push('| 编号 | 检查项 | 问题描述 | 级别 | 责任人 | 截止日期 | 状态 | 备注 |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const issue of session.issues) {
      lines.push(
        `| ${issue.id} | ${mdCell(issue.itemName)} | ${mdCell(issue.title)} | ${SEVERITY_LABELS[issue.severity] || issue.severity} | ${mdCell(issue.owner)} | ${issue.dueDate} | ${ISSUE_STATUS_LABELS[issue.status] || issue.status} | ${mdCell(issue.note)} |`,
      );
    }
  }
  lines.push('');

  const shortage = session.items.filter((item) => item.photoMissing);
  if (shortage.length) {
    lines.push('## 照片未达标项');
    lines.push('');
    for (const item of shortage) {
      lines.push(`- ${item.name}：要求 ${item.photoCount} 张，实拍 ${item.photos.length} 张`);
    }
    lines.push('');
  }

  lines.push('## 检查项明细');
  lines.push('');
  lines.push('| 检查项 | 类别 | 结果 | 照片 | 拍照要求 | 备注 |');
  lines.push('| --- | --- | --- | ---: | --- | --- |');
  for (const item of session.items) {
    lines.push(
      `| ${mdCell(item.name)} | ${mdCell(item.category)} | ${itemResult(item)} | ${item.photos.length}/${item.photoCount} | ${mdCell(item.requirement)} | ${mdCell(item.note)} |`,
    );
  }
  lines.push('');

  const photoItems = session.items.filter((item) => item.photos.length);
  lines.push(`## 照片存档（共 ${summary.photos} 张）`);
  lines.push('');
  if (!photoItems.length) {
    lines.push('_还没有上传照片。_');
  } else {
    for (const item of photoItems) {
      lines.push(`### ${item.name} · ${RESULT_LABELS[item.result] || item.result}（${item.photos.length} 张）`);
      lines.push('');
      for (const photo of item.photos) {
        lines.push(`- ${photo.fileName}（${formatBytes(photo.size)}）：\`${photo.relativePath}\``);
      }
      lines.push('');
    }
    lines.push(`照片存档目录：\`${path.join('photos', session.id)}\`（相对数据目录 ${resolveDataDir(meta.dataDir)}）。`);
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push(`本报告由 \`dsh-store-inspection\` 于 ${localDateStamp()} 在本机生成，照片原图已归档，未上传云端。`);
  lines.push('');
  return lines.join('\n');
}

const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
};

function dataUri(file) {
  try {
    const ext = path.extname(file).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return '';
  }
}

export function buildHtml(session, config, meta = {}) {
  const summary = sessionSummary(session);
  const embed = config.report.embedPhotos !== false;
  const base = resolveDataDir(meta.dataDir);
  const rows = session.issues
    .map(
      (issue) => `<tr>
<td>${escapeHtml(issue.id)}</td>
<td>${escapeHtml(issue.itemName)}</td>
<td>${escapeHtml(issue.title)}</td>
<td><span class="sev ${escapeHtml(issue.severity)}">${escapeHtml(SEVERITY_LABELS[issue.severity] || issue.severity)}</span></td>
<td>${escapeHtml(issue.owner)}</td>
<td>${escapeHtml(issue.dueDate)}</td>
<td><span class="status ${escapeHtml(issue.status)}">${escapeHtml(ISSUE_STATUS_LABELS[issue.status] || issue.status)}</span></td>
<td>${escapeHtml(issue.note)}</td>
</tr>`,
    )
    .join('\n');

  const itemRows = session.items
    .map(
      (item) => `<tr>
<td>${escapeHtml(item.name)}</td>
<td>${escapeHtml(item.category)}</td>
<td class="result ${escapeHtml(item.result)}">${escapeHtml(itemResult(item))}</td>
<td>${item.photos.length}/${item.photoCount}</td>
<td>${escapeHtml(item.requirement)}</td>
<td>${escapeHtml(item.note)}</td>
</tr>`,
    )
    .join('\n');

  const photoSections = session.items
    .filter((item) => item.photos.length)
    .map((item) => {
      const photos = item.photos
        .map((photo) => {
          const file = path.join(base, photo.relativePath);
          const src = embed ? dataUri(file) : photo.relativePath;
          const img = src ? `<img src="${src}" alt="${escapeHtml(photo.fileName)}">` : '<div class="missing">照片文件缺失</div>';
          return `<figure>${img}<figcaption>${escapeHtml(photo.fileName)} · ${formatBytes(photo.size)}</figcaption></figure>`;
        })
        .join('\n');
      return `<section class="photo-group"><h3>${escapeHtml(item.name)} · ${escapeHtml(RESULT_LABELS[item.result] || item.result)}（${item.photos.length} 张）</h3><div class="photos">${photos}</div></section>`;
    })
    .join('\n');

  const shortage = session.items.filter((item) => item.photoMissing);
  const shortageHtml = shortage.length
    ? `<h2>照片未达标项</h2><ul>${shortage.map((item) => `<li>${escapeHtml(item.name)}：要求 ${item.photoCount} 张，实拍 ${item.photos.length} 张</li>`).join('')}</ul>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${escapeHtml(config.report.title || '门店巡店报告')} · ${escapeHtml(session.storeName)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif; color: #1f2933; line-height: 1.6; font-size: 12.5px; margin: 0 auto; max-width: 900px; padding: 24px; }
  h1 { font-size: 22px; border-bottom: 2px solid #1f2933; padding-bottom: 8px; }
  h2 { font-size: 16px; margin-top: 24px; border-left: 4px solid #b04a2f; padding-left: 8px; }
  h3 { font-size: 14px; margin: 16px 0 8px; }
  .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 20px; margin: 12px 0 4px; }
  .meta div { border-bottom: 1px dashed #d7dde3; padding: 3px 0; }
  .meta b { display: inline-block; min-width: 92px; color: #52606d; font-weight: 600; }
  .kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; margin: 12px 0; }
  .kpi { background: #f7f4ef; border: 1px solid #e4ddd2; border-radius: 6px; padding: 8px; text-align: center; }
  .kpi b { display: block; font-size: 20px; }
  .kpi span { color: #6b7785; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; }
  th, td { border: 1px solid #cbd2d9; padding: 5px 7px; text-align: left; vertical-align: top; }
  th { background: #eef1f0; }
  tr { page-break-inside: avoid; }
  .sev.critical, .sev.major { color: #a61b1b; font-weight: 700; }
  .sev.minor { color: #8a6d1d; }
  .status.open { color: #a61b1b; }
  .status.done { color: #216e39; }
  .status.canceled { color: #6b7785; }
  .result.fail { color: #a61b1b; font-weight: 700; }
  .result.pass { color: #216e39; }
  .photos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  figure { margin: 0; border: 1px solid #d7dde3; border-radius: 6px; overflow: hidden; background: #fafafa; }
  figure img { display: block; width: 100%; height: 150px; object-fit: contain; background: #fff; }
  figcaption { font-size: 10.5px; color: #52606d; padding: 4px 6px; word-break: break-all; }
  .missing { height: 150px; display: flex; align-items: center; justify-content: center; color: #a61b1b; }
  @media print { body { padding: 0; max-width: none; } .photos { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
</head>
<body>
<h1>${escapeHtml(config.report.title || '门店巡店报告')} · ${escapeHtml(session.storeName)}</h1>
<div class="meta">
  <div><b>巡店日期</b>${escapeHtml(session.date)}</div>
  <div><b>记录编号</b>${escapeHtml(session.id)}</div>
  <div><b>巡店人</b>${escapeHtml(session.inspector || '未填写')}</div>
  <div><b>门店负责人</b>${escapeHtml(session.storeManager || '未填写')}</div>
  <div><b>巡店模板</b>${escapeHtml(session.templateName)}（${escapeHtml(session.templateId)}）</div>
  <div><b>状态</b>${escapeHtml(statusText(session))}</div>
</div>
<h2>概览</h2>
<div class="kpis">
  <div class="kpi"><b>${summary.items}</b><span>检查项</span></div>
  <div class="kpi"><b>${summary.checked}</b><span>已检查</span></div>
  <div class="kpi"><b>${summary.passed}</b><span>合格</span></div>
  <div class="kpi"><b>${summary.failed}</b><span>问题项</span></div>
  <div class="kpi"><b>${summary.photoMissing}</b><span>照片未达标</span></div>
  <div class="kpi"><b>${summary.openIssues}</b><span>待整改</span></div>
</div>
<h2>问题与整改任务</h2>
${rows ? `<table><thead><tr><th>编号</th><th>检查项</th><th>问题描述</th><th>级别</th><th>责任人</th><th>截止日期</th><th>状态</th><th>备注</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="muted">本次巡店未记录问题。</p>'}
${shortageHtml}
<h2>检查项明细</h2>
<table><thead><tr><th>检查项</th><th>类别</th><th>结果</th><th>照片</th><th>拍照要求</th><th>备注</th></tr></thead><tbody>${itemRows}</tbody></table>
<h2>照片存档（共 ${summary.photos} 张）</h2>
${photoSections || '<p class="muted">还没有上传照片。</p>'}
<hr>
<p class="muted">本报告由 dsh-store-inspection 于 ${localDateStamp()} 在本机生成，照片原图已归档，未上传云端。</p>
</body>
</html>`;
}

export function exportReport(dataDir, session, outDir, config = { report: { title: '门店巡店报告', embedPhotos: true } }) {
  const conf = config;
  const target = ensureDir(outDir ? path.resolve(outDir) : path.join(resolveDataDir(dataDir), 'reports', session.id));
  const stem = safeFileStem(`${conf.report.title || '门店巡店报告'}-${session.storeName}-${session.date}`, 'inspection-report');
  const markdownFile = path.join(target, `${stem}.md`);
  const htmlFile = path.join(target, `${stem}.html`);
  const markdown = buildMarkdown(session, conf, { dataDir });
  const html = buildHtml(session, conf, { dataDir });
  fs.writeFileSync(markdownFile, markdown, 'utf8');
  fs.writeFileSync(htmlFile, html, 'utf8');
  return {
    sessionId: session.id,
    storeName: session.storeName,
    markdownFile,
    htmlFile,
    bytes: { markdown: Buffer.byteLength(markdown), html: Buffer.byteLength(html) },
  };
}
