// Copies rounds to a private GitHub repository and merges in rounds from other devices.
import { db, save, snapshot, absorb } from './store.js';

const FILE = 'rounds.json';

const say = {
  401: 'GitHub no longer accepts the access key. Make a new one and connect again.',
  403: 'The access key cannot write to that repository. Give it Contents: Read and write.',
  404: 'GitHub cannot find that repository with this key. Check the name, and that the key covers it.'
};

async function call(sync, path, options = {}) {
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${sync.repo}${path}`, {
      cache: 'no-store', ...options,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${sync.token}`, ...options.headers }
    });
  } catch { throw Object.assign(new Error('No connection to GitHub. It tries again when you have signal.'), { offline: true }); }
  if (res.ok) return res;
  throw Object.assign(new Error(say[res.status] || `GitHub returned an error (${res.status}). It tries again next time.`), { status: res.status });
}

const encode = text => {
  let out = '';
  for (const byte of new TextEncoder().encode(text)) out += String.fromCharCode(byte);
  return btoa(out);
};
const decode = base64 => new TextDecoder().decode(Uint8Array.from(atob(base64.replace(/\s/g, '')), c => c.charCodeAt(0)));

async function read(sync) {
  let file;
  try { file = await (await call(sync, `/contents/${FILE}`)).json(); }
  catch (e) { if (e.status === 404) return { text: '', sha: undefined }; throw e; }
  // GitHub leaves the content out of files over 1 MB.
  const text = file.encoding === 'base64' && file.content ? decode(file.content)
    : await (await call(sync, `/contents/${FILE}`, { headers: { Accept: 'application/vnd.github.raw+json' } })).text();
  return { text, sha: file.sha };
}

async function exchange(sync) {
  const { text, sha } = await read(sync);
  let added = 0;
  if (text) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`${FILE} in the repository is damaged. Restore an earlier version of it on GitHub.`); }
    added = absorb(data);
  }
  const mine = JSON.stringify(snapshot(), null, 1);
  if (mine !== text) {
    await call(sync, `/contents/${FILE}`, {
      method: 'PUT', body: JSON.stringify({ message: 'Update rounds', content: encode(mine), sha })
    });
  }
  return added;
}

let running = null, again = false;

export function syncNow() {
  if (!db.sync?.token) return Promise.resolve(0);
  if (running) { again = true; return running; }
  const sync = db.sync;
  running = (async () => {
    try {
      let added;
      try { added = await exchange(sync); }
      catch (e) {
        // Another device wrote first: read its copy and try once more.
        if (e.status !== 409 && e.status !== 422) throw e;
        added = await exchange(sync);
      }
      Object.assign(sync, { last: Date.now(), error: '' });
      return added;
    } catch (e) {
      sync.error = e.offline ? '' : e.message;
      throw e;
    } finally {
      if (db.sync === sync) save('sync');
      running = null;
      if (again) { again = false; queueSync(); }
      dispatchEvent(new Event('synced'));
    }
  })();
  return running;
}

let timer;
export function queueSync() {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow().catch(() => {}), 3000);
}

export async function connect(repo, token) {
  const info = await (await call({ repo, token }, '')).json();
  if (!info.private) throw new Error('That repository is public, so anyone could read your scores. Make it private first.');
  db.sync = { repo, token, last: null, error: '' };
  save('sync');
  return syncNow();
}

export function disconnect() {
  db.sync = null;
  save('sync');
}
