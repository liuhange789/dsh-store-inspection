import path from 'node:path';
import { loadConfig, saveConfig, DEFAULT_CONFIG } from './config.js';
import {
  addIssue,
  getSession,
  markItem,
  publicSession,
  sessionSummary,
  startInspection,
  updateTask,
  uploadPhotos,
} from './inspection.js';
import { exportReport } from './report.js';
import { listSessions } from './store.js';
import { listTemplates, saveTemplate } from './template.js';
import { resolveDataDir } from './util.js';

export const name = 'dsh-store-inspection';
export const inject = ['tools'];

function errorOf(error) {
  return { code: error.code || 'INSPECTION_FAILED', message: error.message };
}

export function apply(ctx, config = {}) {
  const baseConfig = { ...config };
  const dataDirOf = (args = {}) => resolveDataDir(args.dataDir || baseConfig.dataDir);
  const configOf = (args = {}) => loadConfig(dataDirOf(args));

  ctx.tools.register({
    name: 'inspect_template_save',
    description:
      '保存门店巡店模板：定义检查项、拍照要求（每项需要几张照片）、常见问题预设、默认责任人与整改天数。可用 preset=standard 一键写入内置的六项连锁门店标准巡店表。',
    parameters: {
      type: 'object',
      properties: {
        preset: { type: 'string', enum: ['standard'], description: '使用内置标准巡店模板' },
        template: {
          type: 'object',
          description: '自定义模板：{ id, name, storeType, items: [{ id, name, category, requirement, photoCount, issuePresets, defaultOwner, defaultDueDays }] }',
        },
        dataDir: { type: 'string' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, template: { type: 'object' }, created: { type: 'boolean' }, total: { type: 'number' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `${value.created ? '已创建' : '已更新'}巡店模板「${value.template.name}」，共 ${value.template.items.length} 个检查项，当前 ${value.total} 个模板`
            : `保存失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        if (!args.preset && !args.template) {
          return { ok: false, error: { code: 'TEMPLATE_REQUIRED', message: '请提供 template 对象，或设置 preset=standard' } };
        }
        const result = saveTemplate(dataDirOf(args), args.template, { preset: args.preset === 'standard' });
        return { ok: true, ...result };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_template_list',
    description: '查看已保存的巡店模板清单。',
    parameters: { type: 'object', properties: { dataDir: { type: 'string' } } },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, templates: { type: 'array' }, error: { type: 'object' } } },
      render: (_args, value) => [
        { type: 'text', text: value?.ok ? `共 ${value.templates.length} 个巡店模板` : `读取失败：${value?.error?.message || '未知错误'}` },
      ],
    },
    async execute(args = {}) {
      try {
        return { ok: true, templates: listTemplates(dataDirOf(args)) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_start',
    description: '开始一次门店巡店：指定门店、巡店人、日期和模板，生成待检查项清单。不传 templateId 且只有一个模板时自动使用。',
    parameters: {
      type: 'object',
      properties: {
        storeName: { type: 'string', description: '门店名称' },
        storeCode: { type: 'string', description: '门店编号' },
        storeManager: { type: 'string', description: '门店负责人（默认整改责任人）' },
        inspector: { type: 'string', description: '巡店人' },
        date: { type: 'string', description: '巡店日期 YYYY-MM-DD，默认今天' },
        templateId: { type: 'string' },
        note: { type: 'string' },
        dataDir: { type: 'string' },
      },
      required: ['storeName'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, session: { type: 'object' }, summary: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `已开始 ${value.session.storeName} 的巡店（${value.session.id}），共 ${value.session.items.length} 个检查项，等待逐项上传照片并标记结果`
            : `开始失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const session = startInspection(dataDirOf(args), args, configOf(args));
        return { ok: true, session, summary: sessionSummary(session) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_upload_photos',
    description:
      '按检查项上传巡店照片：照片按哈希去重并归档到本地数据目录，不压缩、不上传云端。可一次传多张，返回新增、重复与被跳过的文件。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        itemId: { type: 'string', description: '检查项 id，如 cold-storage' },
        files: { type: 'array', items: { type: 'string' }, description: '照片文件路径数组' },
        dataDir: { type: 'string' },
      },
      required: ['sessionId', 'itemId'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, added: { type: 'array' }, duplicates: { type: 'array' }, skipped: { type: 'array' }, item: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `「${value.item.name}」新增 ${value.added.length} 张照片，重复 ${value.duplicates.length} 张，跳过 ${value.skipped.length} 个`
            : `上传失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const files = args.files || args.file || args.dir;
        const result = uploadPhotos(dataDirOf(args), args.sessionId, args.itemId, files, configOf(args));
        return { ok: true, ...result };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_mark_item',
    description:
      '标记检查项结果：pass 合格 / fail 有问题 / na 不适用。fail 时传入 issues（问题描述数组，可用模板预设），自动生成带责任人、截止日期的整改任务；照片未达要求时给出提醒。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        itemId: { type: 'string' },
        result: { type: 'string', enum: ['pending', 'pass', 'fail', 'na'] },
        note: { type: 'string', description: '现场备注；fail 且未传 issues 时作为问题描述' },
        issues: {
          type: 'array',
          description: '问题数组，元素可为字符串或 { title, severity(critical/major/minor), owner, dueDate, note }',
          items: { type: ['string', 'object'] },
        },
        dataDir: { type: 'string' },
      },
      required: ['sessionId', 'itemId', 'result'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, item: { type: 'object' }, issues: { type: 'array' }, warnings: { type: 'array' }, summary: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `「${value.item.name}」已标记为 ${value.item.result}${value.issues.length ? `，生成 ${value.issues.length} 条整改任务` : ''}${value.warnings.length ? `；提醒：${value.warnings.map((warning) => warning.message).join('；')}` : ''}`
            : `标记失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const result = markItem(dataDirOf(args), args.sessionId, args.itemId, args, configOf(args));
        return { ok: true, ...result, summary: sessionSummary(result.session) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_issue_add',
    description: '手动补充一条巡店问题并生成整改任务（适用于非固定检查项发现的临时问题）。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        itemId: { type: 'string' },
        title: { type: 'string', description: '问题描述，如「冷藏柜温度显示缺失」' },
        severity: { type: 'string', enum: ['critical', 'major', 'minor'] },
        owner: { type: 'string', description: '责任人，默认门店负责人' },
        dueDate: { type: 'string', description: '截止日期 YYYY-MM-DD，默认按整改天数计算' },
        note: { type: 'string' },
        dataDir: { type: 'string' },
      },
      required: ['sessionId', 'itemId', 'title'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, issue: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `已新增问题 ${value.issue.id}：${value.issue.title}，责任人 ${value.issue.owner}，截止 ${value.issue.dueDate}`
            : `新增失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const result = addIssue(dataDirOf(args), args.sessionId, args, configOf(args));
        return { ok: true, issue: result.issue };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_task_update',
    description: '更新整改任务：修改责任人、截止日期、状态（open 待整改 / done 已完成 / canceled 已取消）与备注。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        issueId: { type: 'string' },
        status: { type: 'string', enum: ['open', 'done', 'canceled'] },
        owner: { type: 'string' },
        dueDate: { type: 'string' },
        note: { type: 'string' },
        dataDir: { type: 'string' },
      },
      required: ['sessionId', 'issueId'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, issue: { type: 'object' }, summary: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `整改任务 ${value.issue.id} 已更新：${value.issue.status}，责任人 ${value.issue.owner}，截止 ${value.issue.dueDate}`
            : `更新失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const result = updateTask(dataDirOf(args), args.sessionId, args.issueId, args);
        return { ok: true, issue: result.issue, summary: sessionSummary(result.session) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_get',
    description: '查看巡店记录：传 sessionId 返回完整明细（检查项、照片、问题与整改任务）；不传则返回最近的巡店列表。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        dataDir: { type: 'string' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, session: { type: 'object' }, sessions: { type: 'array' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? value.session
              ? `${value.session.storeName} ${value.session.date}：${value.session.items.length} 个检查项，${value.session.issues.length} 条问题`
              : `共 ${value.sessions.length} 条巡店记录`
            : `读取失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const dataDir = dataDirOf(args);
        if (args.sessionId) {
          const session = getSession(dataDir, args.sessionId);
          return { ok: true, session: publicSession(session, dataDir) };
        }
        return { ok: true, sessions: listSessions(dataDir).map(sessionSummary) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_report',
    description:
      '生成可打印/可转发的巡店报告：Markdown + A4 打印优化 HTML，HTML 默认内嵌照片（自包含，可直接转发）。报告含概览、问题与整改任务、检查项明细、照片存档。',
    parameters: {
      type: 'object',
      properties: {
        sessionId: { type: 'string' },
        outDir: { type: 'string', description: '输出目录，默认数据目录下 reports/<sessionId>' },
        dataDir: { type: 'string' },
      },
      required: ['sessionId'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, files: { type: 'object' }, summary: { type: 'object' }, error: { type: 'object' } } },
      render: (_args, value) => [
        {
          type: 'text',
          text: value?.ok
            ? `已生成巡店报告（${value.summary.issues} 条问题 / ${value.summary.openIssues} 条待整改）：\n- Markdown: ${value.files.markdownFile}\n- HTML: ${value.files.htmlFile}`
            : `生成失败：${value?.error?.message || '未知错误'}`,
        },
      ],
    },
    async execute(args = {}) {
      try {
        const dataDir = dataDirOf(args);
        const session = getSession(dataDir, args.sessionId);
        const files = exportReport(dataDir, session, args.outDir, configOf(args));
        return { ok: true, files, summary: sessionSummary(session) };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });

  ctx.tools.register({
    name: 'inspect_config',
    description: '读取或更新巡店配置：默认整改天数、默认责任人、单检查项照片上限、报告标题与是否内嵌照片。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'] },
        patch: { type: 'object' },
        dataDir: { type: 'string' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, config: { type: 'object' }, configFile: { type: 'string' }, error: { type: 'object' } } },
      render: (_args, value) => [
        { type: 'text', text: value?.ok ? `配置${value.action === 'set' ? '已更新' : '如下'}：${value.configFile}` : `配置失败：${value?.error?.message || '未知错误'}` },
      ],
    },
    async execute(args = {}) {
      try {
        const dataDir = dataDirOf(args);
        if (args.action === 'get') return { ok: true, action: 'get', config: loadConfig(dataDir), configFile: path.join(dataDir, 'config.json') };
        if (!args.patch || typeof args.patch !== 'object' || Array.isArray(args.patch)) {
          return { ok: false, error: { code: 'INVALID_PATCH', message: 'patch 必须是对象' } };
        }
        const updated = saveConfig(dataDir, args.patch);
        return { ok: true, action: 'set', config: updated, configFile: path.join(dataDir, 'config.json') };
      } catch (error) {
        return { ok: false, error: errorOf(error) };
      }
    },
  });
}

export { DEFAULT_CONFIG };
