import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG } from '../../lib/config.js';
import { addIssue, getSession, markItem, startInspection, uploadPhotos } from '../../lib/inspection.js';
import { saveTemplate } from '../../lib/template.js';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const fixture = (name) => path.join(here, '..', 'fixtures', name);

export function seedSession(dataDir) {
  saveTemplate(dataDir, null, { preset: true });
  const session = startInspection(
    dataDir,
    { storeName: '测试门店', storeCode: 'S001', storeManager: '王店长', inspector: '李督导', date: '2026-12-07' },
    DEFAULT_CONFIG,
  );
  uploadPhotos(dataDir, session.id, 'cold-storage', [fixture('photo-a.png'), fixture('photo-b.png')], DEFAULT_CONFIG);
  markItem(
    dataDir,
    session.id,
    'cold-storage',
    { result: 'fail', issues: ['冷藏柜温度显示缺失'] },
    DEFAULT_CONFIG,
  );
  markItem(dataDir, session.id, 'expiry', { result: 'pass' }, DEFAULT_CONFIG);
  addIssue(
    dataDir,
    session.id,
    { itemId: 'checkout', title: '收款码缺失', owner: '张收银', dueDate: '2026-12-09' },
    DEFAULT_CONFIG,
  );
  return getSession(dataDir, session.id);
}

export function copyFixture(name, target) {
  fs.copyFileSync(fixture(name), target);
  return target;
}
