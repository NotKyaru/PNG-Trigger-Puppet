import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './api';

const answer = (headers: Record<string, string> = {}) => vi.fn(async () => new Response('{}', { headers }));
const urls = (f: ReturnType<typeof answer>) => f.mock.calls.map(c => (c as unknown[])[0]);

describe('api', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('saves name the model and profile that were loaded', async () => {
    vi.stubGlobal('fetch', answer({ 'X-Model': 'meddy', 'X-Profile': 'default' }));
    await api.getModel();
    await api.getProfile();
    const f = answer();
    vi.stubGlobal('fetch', f);
    await api.put('/model/model.json', '{}');
    await api.put('/profile.json', '{}');
    expect(urls(f)).toEqual(['/model/model.json?model=meddy', '/profile.json?profile=default']);
  });

  it('saves carry the revision they loaded, then the one the host answers', async () => {
    vi.stubGlobal('fetch', answer({ 'X-Model': 'meddy', 'X-Profile': 'default', 'X-Rev': '100' }));
    await api.getModel();
    await api.getProfile();
    const f = answer({ 'X-Rev': '200' });
    vi.stubGlobal('fetch', f);
    await api.put('/model/model.json', '{}');
    await api.put('/model/model.json', '{}');
    await api.put('/model/a.png', new Blob([])); // images aren't merged: no revision
    await api.put('/profile.json', '{}');
    expect(urls(f)).toEqual([
      '/model/model.json?model=meddy&rev=100',
      '/model/model.json?model=meddy&rev=200',
      '/model/a.png?model=meddy',
      '/profile.json?profile=default&rev=100',
    ]);
  });

  it("takes renaming the loaded model as its own save, not another window's change", async () => {
    vi.stubGlobal('fetch', answer({ 'X-Model': 'meddy', 'X-Rev': '100' }));
    await api.getModel();
    vi.stubGlobal('fetch', answer({ 'X-Model': 'meddy', 'X-Rev': '300' }));
    await api.renameModel('meddy', 'Meddy 2');
    vi.stubGlobal('fetch', answer({ 'X-Model': 'other', 'X-Rev': '999' }));
    await api.renameModel('other', 'Other'); // another model: ours keeps its revision
    const f = answer();
    vi.stubGlobal('fetch', f);
    await api.put('/model/model.json', '{}');
    expect(urls(f)).toEqual(['/model/model.json?model=meddy&rev=300']);
  });

  it('refuses a file over the limit before sending it', async () => {
    const f = answer();
    vi.stubGlobal('fetch', f);
    await expect(api.put('/model/a.png', new Blob([new Uint8Array(64 * 1024 * 1024 + 1)]))).rejects.toThrow('This file is too big (over 64 MB).');
    expect(f).not.toHaveBeenCalled();
  });

  it('says the app is not answering instead of "Failed to fetch"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(api.getLibrary()).rejects.toThrow("PNG-Trigger Puppet isn't answering. Is it still running?");
  });

  it('gives images named like Windows devices a name Windows can store', async () => {
    vi.stubGlobal('fetch', answer());
    expect(await api.uploadImage(new File([], 'CON.png'))).toBe('CON_.png');
    expect(await api.uploadImage(new File([], 'console.png'))).toBe('console.png');
  });
});
