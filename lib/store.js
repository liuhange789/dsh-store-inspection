import fs from 'node:fs';
import path from 'node:path';
import { fail, readJson, resolveDataDir, writeJsonAtomic } from './util.js';

const SESSION_DIR = 'inspections';

export function sessionDir(dataDir) {
  return path.join(resolveDataDir(dataDir), SESSION_DIR);
}

export function sessionFile(dataDir, sessionId) {
  const id = String(sessionId || '');
  if (!/^[A-Za-z0-9._-]+$/.test(id)) throw fail('SESSION_ID_INVALID', `巡店记录编号不合法：${id}`);
  return path.join(sessionDir(dataDir), `${id}.json`);
}

export function saveSession(dataDir, session) {
  writeJsonAtomic(sessionFile(dataDir, session.id), session);
  return session;
}

export function loadSession(dataDir, sessionId) {
  return readJson(sessionFile(dataDir, sessionId), null);
}

export function listSessions(dataDir) {
  const dir = sessionDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  const sessions = [];
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith('.json')) continue;
    const session = readJson(path.join(dir, entry), null);
    if (session && session.id) sessions.push(session);
  }
  return sessions.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
}
