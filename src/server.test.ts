import { type CodeOperations } from '@tunasand/sdk/app/code';
import { operations } from '@tunasand/sdk/site/operations';
import { describe, expect, it } from 'vitest';
import { type AstroApp, siteCode } from './server.ts';

describe('入口', () => {
  const given: { options?: Parameters<AstroApp['render']>[1] } = {};
  const appOf = (over: Partial<AstroApp> = {}): AstroApp => ({
    match: () => ({}),
    render: async (_r, options) => { given.options = options; return new Response('ok', { headers: { 'x-a': '1' } }); },
    setCookieHeaders: () => [],
    ...over,
  });
  const ops = (open: CodeOperations['open']): CodeOperations => ({ call: async () => 1, open, fetch: async () => new Response(), log: async () => {} });
  const failing = ops(async () => { throw new Error('x'); });
  const ask = async (app: AstroApp, path = '/', init?: RequestInit, given_ = failing) =>
    (await siteCode(app)({ trigger: 'request', request: new Request(`https://site.example${path}`, init) }, given_)) as Response;

  it('渡すのは、失敗のページの読み方だけ', async () => {
    const response = await ask(appOf());
    expect([await response.text(), response.headers.get('x-a')]).toEqual(['ok', '1']);
    expect(Object.keys(given.options!)).toEqual(['prerenderedErrorPageFetch']);
  });

  it('Set-Cookie を、応答のものに足す', async () => {
    const rendered = new Response('ok', { headers: { 'set-cookie': 'a=1' } });
    const app = appOf({ render: async () => rendered, setCookieHeaders: (r) => (r === rendered ? ['b=2', 'c=3; Path=/'] : []) });
    expect((await ask(app)).headers.getSetCookie()).toEqual(['a=1', 'b=2', 'c=3; Path=/']);
  });

  it.each([['/404.html', '/404'], ['/404/index.html', '/404'], ['/404', '/404'], ['/a/404.html', '/a/404'], ['/index.html', '/']])(
    '失敗のページ %s を、静的ファイルの操作で読む', async (from, path) => {
      const opened: unknown[] = [];
      const app = appOf({ render: (_r, o) => o.prerenderedErrorPageFetch(`https://localhost${from}`) });
      const response = await ask(app, '/x', {}, ops(async (...args) => { opened.push(args); return new Response('page'); }));
      expect(await response.text()).toBe('page');
      expect(opened).toEqual([['files.static', { path }]]);
    });

  it('読めない失敗のページを、ページとして返さない', async () => {
    const app = appOf({ render: (_r, o) => o.prerenderedErrorPageFetch('https://localhost/404.html') });
    await expect(ask(app, '/x', {}, ops(async () => new Response('none', { status: 404 })))).rejects.toThrow('error_page');
  });

  it('末尾のスラッシュの転送', async () => {
    const app = appOf({ match: (r, allow) => {
      const { pathname } = new URL(r.url);
      return pathname === '/ssr' || (allow && pathname === '/about') ? {} : undefined;
    } });
    const to = async (path: string, init?: RequestInit) => (await ask(app, path, init)).headers.get('location');
    expect(await to('/about/?a=1')).toBe('/about?a=1');
    expect(await to('/about//')).toBe('/about');
    expect(await to('/about/', { method: 'HEAD' })).toBe('/about');
    expect(await to('/about/', { method: 'POST' })).toBeNull();
    for (const path of ['/', '/none/', '/ssr/', '/about', '//evil.example/about/', '///']) expect([path, await to(path)]).toEqual([path, null]);
    const all = appOf({ match: (_r, allow) => (allow ? {} : undefined) });
    expect((await ask(all, '//evil.example/')).headers.get('location')).toBeNull();
    expect((await ask(appOf(), '/about/')).status).toBe(200);
  });

  it('ほかの種類を、登録した処理に渡す', async () => {
    const code = siteCode(appOf(), { check: async () => ({ issues: [], values: { n: (await operations().fetch('https://example.jp/')).status } }) });
    expect(await code({ trigger: 'check', name: 'n', input: 1 }, failing)).toEqual({ issues: [], values: { n: 200 } });
    for (const call of [{ trigger: 'event', name: 'n', id: 'i', occurred_at: 't', data: 1 }, { trigger: 'schedule', name: 'n', scheduled_at: 't' }] as const) {
      await expect(code(call, failing)).rejects.toThrow('code_trigger_unregistered');
    }
  });
});
