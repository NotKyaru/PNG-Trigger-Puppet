// Calls to the PNG-Trigger Puppet host (see apps/host/Server.cs for the routes).
export interface Library {
  active: { model: string; profile: string };
  models: { id: string; name: string }[];
  profiles: { id: string; name: string }[];
  /** Recording devices, by the names Windows gives them. */
  mics?: string[];
  /** The app's version ("1.0.0"). */
  version?: string;
}

async function ok(r: Response) {
  if (!r.ok) throw new Error((await r.text()) || `${r.status} ${r.statusText}`);
  return r;
}
const json = <T>(r: Response): Promise<T> => ok(r).then(res => res.json());
const get = <T>(url: string) => fetch(url, { cache: 'no-store' }).then(r => json<T>(r));

export const getLibrary = () => get<Library>('/api/state');
export const getModel = () => get<unknown>('/model/model.json');
export const getProfile = () => get<unknown>('/profile.json');

export const put = (url: string, body: BodyInit) => fetch(url, { method: 'PUT', body }).then(ok);
export const activate = (sel: { model?: string; profile?: string }) =>
  fetch('/api/activate', { method: 'POST', body: JSON.stringify(sel) }).then(r => json<Library>(r));
const post = <T>(url: string, body: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(r => json<T>(r));
/** Changes the name people see (the folder keeps its id). */
export const renameModel = (model: string, name: string) => post<Library>('/api/rename', { model, name });
/** A copy named "<name> copy"; resolves with its id. */
export const duplicateModel = (model: string) => post<{ id: string }>('/api/duplicate', { model });
/** To the Recycle Bin; if it was on screen, the first model left takes over. */
export const deleteModel = (model: string) => post<Library>('/api/delete', { model });
/** Remembered by the app, so its window opens in these colors. */
export const setTheme = (theme: 'light' | 'dark') => fetch('/api/theme', { method: 'POST', body: JSON.stringify({ theme }) }).then(ok);
export const importModel = (file: Blob) => fetch('/api/import', { method: 'PUT', body: file }).then(r => json<{ id: string }>(r));
/** Resolves with the next key or mouse button pressed anywhere (vk 0 = gave up after 15 s). */
export const bind = () => fetch('/api/bind', { method: 'POST' }).then(r => json<{ vk: number }>(r));

/** Uploads an image into the active model's folder; resolves with the file name it got (`free` picks one not in use). */
export async function uploadImage(file: File, free: (name: string) => string = n => n) {
  const name = free(file.name.replace(/[^\w.\- ()]/g, '_').replace(/^\.+/, ''));
  await put('/model/' + encodeURIComponent(name), file);
  return name;
}
