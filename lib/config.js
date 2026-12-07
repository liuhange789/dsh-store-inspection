import path from 'node:path';
import { IMAGE_EXTENSIONS, deepMerge, ensureDir, readJson, resolveDataDir, writeJsonAtomic } from './util.js';

export const DEFAULT_CONFIG = {
  inspection: {
    defaultDueDays: 3,
    defaultOwner: '店长',
    maxPhotosPerItem: 9,
    photoExtensions: IMAGE_EXTENSIONS,
  },
  report: {
    title: '门店巡店报告',
    embedPhotos: true,
  },
};

export function configPath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'config.json');
}

export function loadConfig(dataDir) {
  const raw = readJson(configPath(dataDir), {});
  return deepMerge(DEFAULT_CONFIG, raw && typeof raw === 'object' ? raw : {});
}

export function saveConfig(dataDir, patch) {
  const dir = resolveDataDir(dataDir);
  ensureDir(dir);
  const merged = deepMerge(loadConfig(dir), patch || {});
  writeJsonAtomic(path.join(dir, 'config.json'), merged);
  return merged;
}
