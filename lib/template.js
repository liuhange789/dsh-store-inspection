import path from 'node:path';
import { fail, hashId, nowIso, readJson, resolveDataDir, writeJsonAtomic } from './util.js';

const TEMPLATE_FILE = 'templates.json';

export function defaultTemplate() {
  return {
    id: 'store-standard',
    name: '连锁门店标准巡店表',
    storeType: '便利店 / 社区店',
    description: '覆盖冷链、临期、价签、消防、收银台、员工仪容六类高频检查项，可按门店实际增删。',
    items: [
      {
        id: 'cold-storage',
        name: '冷藏柜温度',
        category: '冷链管理',
        requirement: '拍摄冷藏柜温度显示面板，温度应在 0–8℃；显示缺失或超范围直接判为问题。',
        photoCount: 1,
        issuePresets: ['冷藏柜温度显示缺失', '冷藏柜温度超出范围'],
      },
      {
        id: 'expiry',
        name: '临期商品',
        category: '商品管理',
        requirement: '拍摄临期商品专区与价签，确认临期商品已下架或已贴临期标识。',
        photoCount: 1,
        issuePresets: ['临期商品未下架', '临期标识缺失'],
      },
      {
        id: 'price-tag',
        name: '价签一致',
        category: '商品管理',
        requirement: '拍摄货架商品与对应价签，确认价签齐全、价格与系统一致。',
        photoCount: 1,
        issuePresets: ['价签缺失', '价签与商品不符'],
      },
      {
        id: 'fire-exit',
        name: '消防通道',
        category: '安全管理',
        requirement: '拍摄消防通道与灭火器，确认通道无堆物、灭火器在有效期内。',
        photoCount: 1,
        issuePresets: ['消防通道被占用', '灭火器过期'],
      },
      {
        id: 'checkout',
        name: '收银台',
        category: '门店形象',
        requirement: '拍摄收银台正面，确认台面整洁、收款码与会员物料齐全。',
        photoCount: 1,
        issuePresets: ['收银台杂乱', '收款码缺失'],
      },
      {
        id: 'staff',
        name: '员工仪容',
        category: '门店形象',
        requirement: '拍摄当班员工，确认着工服、佩戴工牌，餐饮区需佩戴口罩。',
        photoCount: 1,
        issuePresets: ['未穿工服', '未佩戴口罩'],
      },
    ],
  };
}

function normString(value) {
  return String(value ?? '').trim();
}

function normalizeItem(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw fail('TEMPLATE_ITEM_INVALID', `第 ${index + 1} 个检查项格式不正确`);
  }
  const name = normString(raw.name);
  if (!name) throw fail('TEMPLATE_ITEM_NAME_REQUIRED', `第 ${index + 1} 个检查项缺少 name`);
  const itemId = normString(raw.id) || `item-${index + 1}`;
  const photoCount = raw.photoCount === undefined || raw.photoCount === null ? 1 : Number(raw.photoCount);
  if (!Number.isFinite(photoCount) || photoCount < 0) {
    throw fail('TEMPLATE_PHOTO_COUNT_INVALID', `检查项「${name}」的 photoCount 必须是不小于 0 的数字`);
  }
  const dueDays = raw.defaultDueDays === undefined || raw.defaultDueDays === null ? null : Number(raw.defaultDueDays);
  if (dueDays !== null && (!Number.isFinite(dueDays) || dueDays <= 0)) {
    throw fail('TEMPLATE_DUE_DAYS_INVALID', `检查项「${name}」的 defaultDueDays 必须是正数`);
  }
  return {
    id: itemId,
    name,
    category: normString(raw.category) || '门店管理',
    requirement: normString(raw.requirement),
    photoCount: Math.floor(photoCount),
    issuePresets: Array.isArray(raw.issuePresets) ? raw.issuePresets.map(normString).filter(Boolean) : [],
    defaultOwner: normString(raw.defaultOwner),
    defaultDueDays: dueDays,
  };
}

export function normalizeTemplate(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw fail('TEMPLATE_REQUIRED', '请提供模板对象，或使用 preset=standard');
  }
  const name = normString(raw.name);
  if (!name) throw fail('TEMPLATE_NAME_REQUIRED', '模板缺少 name');
  if (!Array.isArray(raw.items) || !raw.items.length) {
    throw fail('TEMPLATE_ITEMS_REQUIRED', '模板至少需要 1 个检查项');
  }
  const items = raw.items.map(normalizeItem);
  const ids = new Set();
  for (const item of items) {
    if (ids.has(item.id)) throw fail('TEMPLATE_ITEM_DUPLICATE', `检查项 id 重复：${item.id}`);
    ids.add(item.id);
  }
  const id = normString(raw.id) || `tpl-${hashId(`${name}|${items.map((item) => item.id).join(',')}`)}`;
  return {
    id,
    name,
    storeType: normString(raw.storeType),
    description: normString(raw.description),
    items,
    updatedAt: nowIso(),
  };
}

function templateFile(dataDir) {
  return path.join(resolveDataDir(dataDir), TEMPLATE_FILE);
}

export function loadTemplates(dataDir) {
  const rows = readJson(templateFile(dataDir), []);
  return Array.isArray(rows) ? rows : [];
}

export function getTemplate(dataDir, id) {
  return loadTemplates(dataDir).find((template) => template.id === id) || null;
}

export function saveTemplate(dataDir, raw, options = {}) {
  const template = normalizeTemplate(options.preset ? defaultTemplate() : raw);
  const rows = loadTemplates(dataDir);
  const index = rows.findIndex((row) => row.id === template.id);
  const created = index < 0;
  if (created) rows.push(template);
  else rows[index] = template;
  writeJsonAtomic(templateFile(dataDir), rows);
  return { template, created, total: rows.length };
}

export function resolveTemplate(dataDir, templateId) {
  const rows = loadTemplates(dataDir);
  if (templateId) {
    const found = rows.find((template) => template.id === templateId);
    if (!found) throw fail('TEMPLATE_NOT_FOUND', `没有找到巡店模板：${templateId}`);
    return found;
  }
  if (rows.length === 1) return rows[0];
  if (!rows.length) throw fail('TEMPLATE_REQUIRED', '还没有巡店模板，请先调用 inspect_template_save 保存模板');
  throw fail('TEMPLATE_AMBIGUOUS', `有 ${rows.length} 个模板，请用 templateId 指定`);
}

export function listTemplates(dataDir) {
  return loadTemplates(dataDir).map((template) => ({
    id: template.id,
    name: template.name,
    storeType: template.storeType,
    items: template.items.length,
    updatedAt: template.updatedAt,
  }));
}

export { TEMPLATE_FILE };
