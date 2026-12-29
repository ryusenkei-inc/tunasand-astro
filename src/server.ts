import { type CodeHandler, type CodeHandlers, defineCode, withLength } from '@tunasand/sdk/app/code';
import { withOperations } from '@tunasand/sdk/site/operations';
import { staticFile } from '@tunasand/sdk/site/resources';

/* @tunasand/astro の入口 server: Astro の描画を、コードの入口にする（アダプターが入口のモジュールから呼ぶ）
   応答の後の処理（waitUntil）と取得元（clientAddress）を渡さない */

/** Astro の描画のうち、入口が使う部分 */
export type AstroApp = Readonly<{
  match: (request: Request, allowPrerendered?: boolean) => unknown;
  render: (request: Request, options: Readonly<{ routeData?: never; prerenderedErrorPageFetch: (url: string) => Promise<Response> }>) => Promise<Response>;
  setCookieHeaders: (response: Response) => Iterable<string>;
}>;

/** サイトが登録する、要求のほかの種類の処理 */
export type SiteHandlers = Partial<Pick<CodeHandlers, 'event' | 'check' | 'schedule'>>;

/** 事前に描画した失敗のページ（読めなければ、本文のない応答） */
async function errorPageOf(url: string): Promise<Response> {
  const path = new URL(url).pathname.replace(/(?:\/index)?\.html$/, '') || '/';
  return staticFile(path).then((r) => (r.ok ? r : Promise.reject(new Error('error_page'))));
}

/** 末尾のスラッシュだけが違う、事前に描画したページの場所 */
function prerenderedPathOf(app: AstroApp, request: Request): string | null {
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method) || url.pathname.length < 2 || !url.pathname.endsWith('/')) return null;
  url.pathname = url.pathname.replace(/\/+$/, '');
  // 先頭の // は別のホストとして読まれる
  if (url.pathname.startsWith('//') || app.match(new Request(url))) return null;
  return app.match(new Request(url), true) ? url.pathname + url.search : null;
}

/** 入口 */
export function siteCode(app: AstroApp, handlers: SiteHandlers = {}): CodeHandler {
  return defineCode(withOperations({
    request: async ({ request }) => {
      if (!app.match(request)) {
        const location = prerenderedPathOf(app, request);
        if (location !== null) return new Response(null, { status: 308, headers: { location } });
      }
      const rendered = await app.render(request, { prerenderedErrorPageFetch: errorPageOf });
      const cookies = [...app.setCookieHeaders(rendered)];
      const headers = new Headers(rendered.headers);
      for (const cookie of cookies) headers.append('set-cookie', cookie);
      const { status, statusText, body } = rendered;
      return withLength(request.method, new Response(body, { status, statusText, headers }));
    },
    event: handlers.event ?? null,
    check: handlers.check ?? null,
    schedule: handlers.schedule ?? null,
  }));
}
