// Calls to the PNG-Trigger Puppet host (see apps/host/Server.cs for the routes).
export interface Library {
  active: { model: string; profile: string };
  models: { id: string; name: string }[];
  profiles: { id: string; name: string }[];
  /** Recording devices, by the names Windows gives them. */
  mics?: string[];
  /** The profile's microphone isn't plugged in: the Windows default one listens instead. */
  micMissing?: boolean;
  /** The app's version ("1.0.0"). */
  version?: string;
}

/** The host's size limits (MaxUpload, MaxImport in Server.cs), in MB. */
const MAX_UPLOAD_MB = 64, MAX_IMPORT_MB = 300;

/** Refuses a body the host would cut off (the browser then only says "Failed to fetch"). */
function checkSize(body: unknown, maxMb: number) {
  if (body instanceof Blob && body.size > maxMb * 1024 * 1024) throw new Error(`This file is too big (over ${maxMb} MB).`);
}

/** fetch, with "the app is gone" in plain words instead of "Failed to fetch". */
const call = (url: string, init?: RequestInit) =>
  fetch(url, init).catch(() => { throw new Error("PNG-Trigger Puppet isn't answering. Is it still running?"); });

async function ok(r: Response) {
  if (!r.ok) throw Object.assign(new Error((await r.text()) || `${r.status} ${r.statusText}`), { status: r.status });
  return r;
}
const json = <T>(r: Response): Promise<T> => ok(r).then(res => res.json());
const get = <T>(url: string) => call(url, { cache: 'no-store' }).then(r => json<T>(r));

/**
 * The model and profile this panel loaded (the host names them in X-Model / X-Profile; saves go only there), and
 * which save of their file it saw (X-Rev: a save naming an older one would undo another window's, so the host refuses).
 */
const loaded = { model: '', profile: '' }, rev = { model: '', profile: '' };
async function getLoaded(url: string, key: keyof typeof loaded) {
  const r = await ok(await call(url, { cache: 'no-store' }));
  loaded[key] = r.headers.get('X-' + key) ?? '';
  rev[key] = r.headers.get('X-Rev') ?? '';
  return r.json() as Promise<unknown>;
}

export const getLibrary = () => get<Library>('/api/state');
export const getModel = () => getLoaded('/model/model.json', 'model');
export const getProfile = () => getLoaded('/profile.json', 'profile');

/** Saves into the loaded profile (/profile.json) or model (/model/<file>); the host refuses if another window switched or saved since. */
export async function put(url: string, body: BodyInit) {
  checkSize(body, MAX_UPLOAD_MB);
  const key = url === '/profile.json' ? 'profile' : 'model';
  const edited = url === '/profile.json' || url === '/model/model.json'; // images are only added or replaced, never merged
  const r = await ok(await call(`${url}?${key}=${encodeURIComponent(loaded[key])}${edited && rev[key] ? '&rev=' + rev[key] : ''}`, { method: 'PUT', body }));
  if (edited) rev[key] = r.headers.get('X-Rev') ?? '';
  return r;
}
export const activate = (sel: { model?: string; profile?: string }) =>
  call('/api/activate', { method: 'POST', body: JSON.stringify(sel) }).then(r => json<Library>(r));
const post = <T>(url: string, body: unknown) => call(url, { method: 'POST', body: JSON.stringify(body) }).then(r => json<T>(r));
/** Changes the name people see (the folder keeps its id). */
export async function renameModel(model: string, name: string) {
  const r = await ok(await call('/api/rename', { method: 'POST', body: JSON.stringify({ model, name }) }));
  if (r.headers.get('X-Model') === loaded.model) rev.model = r.headers.get('X-Rev') ?? ''; // our own rename isn't another window's change
  return r.json() as Promise<Library>;
}
/** A copy named "<name> copy"; resolves with its id. */
export const duplicateModel = (model: string) => post<{ id: string }>('/api/duplicate', { model });
/** To the Recycle Bin; if it was on screen, the first model left takes over. */
export const deleteModel = (model: string) => post<Library>('/api/delete', { model });
/** Remembered by the app, so its window opens in these colors. */
export const setTheme = (theme: 'light' | 'dark') => call('/api/theme', { method: 'POST', body: JSON.stringify({ theme }) }).then(ok);
export async function importModel(file: Blob) {
  checkSize(file, MAX_IMPORT_MB);
  return json<{ id: string }>(await call('/api/import', { method: 'PUT', body: file }));
}
/** Resolves with the next key or mouse button pressed anywhere (vk 0 = gave up after 15 s). */
export const bind = () => call('/api/bind', { method: 'POST' }).then(r => json<{ vk: number }>(r));

/** Uploads an image into the active model's folder; resolves with the file name it got (`free` picks one not in use). */
export async function uploadImage(file: File, free: (name: string) => string = n => n) {
  const safe = file.name.replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, '')
    .replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=[. ]|$)/i, '$1_'); // con.png etc. are devices to Windows, not files
  const name = free(safe);
  await put('/model/' + encodeURIComponent(name), file);
  return name;
}
