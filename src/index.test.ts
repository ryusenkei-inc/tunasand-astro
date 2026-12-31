import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildArtifact, siteDigestOf } from '@tunasand/sdk/app/artifact';
import { siteBuildOf, sitePathOf } from '@tunasand/sdk/app/build';
import { describe, expect, it } from 'vitest';
import { buildSite } from '../test/build.ts';
import { prerenderedPages, withoutLocalPaths } from './index.ts';

describe('ビルドの出力', () => {
  it('事前に描画したページだけを、URL のパスにする', () => {
    expect(prerenderedPages(['index.html', 'about/index.html', '404.html', 'verify.html', 'blog/日本/index.html', 'a.css', 'flat.html'],
      ['', 'about/', '404', 'blog/%E6%97%A5%E6%9C%AC/', '/flat'])).toEqual({
      'index.html': '/', 'about/index.html': '/about', '404.html': '/404', 'blog/日本/index.html': '/blog/%E6%97%A5%E6%9C%AC', 'flat.html': '/flat',
    });
  });

  it('復号した文字、予約の文字、%27、小文字の16進のどれで書かれたパスでも、SDK の正規の形で照合し、その形をページの URL のパスにすること', () => {
    expect(prerenderedPages(['s/日本/index.html', "s/it's/index.html", 's/a(b)/index.html', 's/a b/index.html', 's/x!y.html', 's/none/index.html'],
      ['s/%e6%97%a5%e6%9c%ac/', 's/it%27s/', "s/a%28b%29", '/s/a%20b/', 's/x!y', 's/other/'])).toEqual({
      's/日本/index.html': '/s/%E6%97%A5%E6%9C%AC', "s/it's/index.html": "/s/it's", 's/a(b)/index.html': '/s/a(b)', 's/a b/index.html': '/s/a%20b', 's/x!y.html': '/s/x!y',
    });
  });

  it('正規にできないパスのファイルは、ページにしないこと', () => {
    expect(prerenderedPages(['50%/index.html', 'a%2Fb/index.html', 'ok/index.html'], ['50%/', 'a%2Fb/', 'ok/'])).toEqual({ 'ok/index.html': '/ok' });
  });

  it('PC のパスを残さない', () => {
    const root = join(homedir(), 'work', 'site');
    const text = withoutLocalPaths([root, join(root, 'src', 'a.astro').replaceAll('\\', '/'), JSON.stringify(join(homedir(), '.cache')), `file:///${root.replaceAll('\\', '/')}/x`]
      .join('\n'), root);
    expect(text).not.toContain(homedir());
    expect(text).not.toContain(homedir().replaceAll('\\', '/'));
    expect(text).toContain('/site/src/a.astro');
  });

  const config = (options: string, rest = 'session: false,') =>
    `import tunasand from '../../src/index.ts';\nexport default { output: 'server', ${rest} adapter: tunasand(${options}) };\n`;

  it.each([
    ['セッション', { 'astro.config.ts': config('{}', '') }, 'session: false'],
    ['オリジン', { 'astro.config.ts': config('{}', "session: false, site: 'https://example.com',") }, 'Remove site'],
    ['base', { 'astro.config.ts': config('{}', "session: false, base: '/x',") }, 'Remove base'],
    ['ないマイグレーション', { 'astro.config.ts': config("{ migrations: 'db' }") }, 'Set migrations to a directory'],
    ['画像の変換', { 'astro.config.ts': config('{}', "session: false, image: { service: { entrypoint: './image.ts' } },"), 'image.ts': 'export default {};' }, 'Remove image.service'],
    ['末尾のスラッシュ', { 'astro.config.ts': config('{}', "session: false, trailingSlash: 'always',") }, 'trailingSlash'],
    ['サーバーの島', { 'src/lib/Island.astro': '<p>island</p>',
      'src/pages/i.astro': "---\nimport Island from '../lib/Island.astro';\n---\n<Island server:defer />" }, 'Remove server:defer'],
    ['事前に描画するページの島', { 'src/lib/Island.astro': '<p>island</p>',
      'src/pages/i.astro': "---\nimport Island from '../lib/Island.astro';\nexport const prerender = true;\n---\n<Island server:defer />" }, 'Remove server:defer'],
    ['async_hooks', { 'src/pages/x.ts': "import { AsyncLocalStorage } from 'node:async_hooks';\nexport const GET = () => new Response(String(new AsyncLocalStorage()));" },
      'Use scopedValue()'],
  ])('%s の指定を、直し方つきで失敗とする', async (_, files, message) => {
    const site = await buildSite(files);
    try {
      expect(site.ok).toBe(false);
      expect(site.output).toContain(message);
    } finally {
      site.remove();
    }
  }, 60_000);

  it.each([
    ['鍵が静的ファイルに残る', { 'public/key.txt': Buffer.alloc(32, 9).toString('base64') }, 'the server island key could not be removed'],
    ['Astro が鍵を読む文が変わった', { 'astro.config.ts': config('{}', `session: false, vite: { plugins: [{ name: 'changed', enforce: 'pre',
      transform: (code, id) => (id.includes('/core/app/manifest.js') ? code.replace('const key =', 'const  key =') : null) }] },`) }, 'in an unknown way'],
    ['島の有無が分からない', { 'astro.config.ts': config('{}', `session: false, vite: { plugins: [{ name: 'changed', enforce: 'pre',
      configResolved: (c) => { c.plugins.find((p) => p.name === 'astro:server-islands').api = undefined; } }] },`) }, 'does not tell whether server islands are used'],
  ])('%s ビルドを、失敗とする', async (_, files, message) => {
    const site = await buildSite(files as Record<string, string>, { ASTRO_KEY: Buffer.alloc(32, 9).toString('base64') });
    try {
      expect([site.ok, site.output]).toEqual([false, expect.stringContaining(message)]);
    } finally {
      site.remove();
    }
  }, 60_000);

  it('場所と鍵が違っても、同じソースからは同じ成果物になり、鍵が残らない', async () => {
    const keys = [1, 2].map((n) => Buffer.alloc(32, n).toString('base64'));
    const digests: string[] = [];
    for (const vars of [{ ASTRO_KEY: keys[0]! }, { ASTRO_KEY: keys[1]! }, {}] as Record<string, string>[]) {
      const site = await buildSite({}, vars);
      try {
        expect([site.output, site.ok]).toEqual([site.output, true]);
        const build = siteBuildOf(JSON.parse(readFileSync(join(site.dist, 'tunasand-build.json'), 'utf8')))!;
        const { artifact } = await buildArtifact({ dir: site.dist, build, manifestVersion: 1, targets: { values: [], localPaths: [homedir()] } });
        digests.push(await siteDigestOf(artifact!.index));
        const all = [...artifact!.contents.values()].map((read) => Buffer.from(read()).toString('utf8')).join('');
        expect(all.match(/"key":"[^"]*"/g)).toEqual(['"key":""']);
        for (const key of keys) expect(all).not.toContain(key);
      } finally {
        site.remove();
      }
    }
    expect(new Set(digests).size).toBe(1);
  }, 120_000);

  it('日本語と予約の文字のページを、正規の形の URL のパスにすること', async () => {
    const ids = ["it's", 'a(b)', '日本語', 'a b', 'x!y'];
    const site = await buildSite({
      'src/pages/s/[id].astro': `---
export const prerender = true;
export const getStaticPaths = () => ${JSON.stringify(ids.map((id) => ({ params: { id } })))};
---
<p>s</p>`,
    });
    try {
      expect([site.output, site.ok]).toEqual([site.output, true]);
      const build = siteBuildOf(JSON.parse(readFileSync(join(site.dist, 'tunasand-build.json'), 'utf8')))!;
      expect(Object.fromEntries(Object.entries(build.pages!).filter(([file]) => file.startsWith('s/')))).toEqual({
        "s/it's/index.html": "/s/it's", 's/a(b)/index.html': '/s/a(b)', 's/日本語/index.html': '/s/%E6%97%A5%E6%9C%AC%E8%AA%9E', 's/a b/index.html': '/s/a%20b', 's/x!y/index.html': '/s/x!y',
      });
      expect(Object.values(build.pages!).every((path) => sitePathOf(path) === path)).toBe(true);
    } finally {
      site.remove();
    }
  }, 60_000);

  it('wasm を別のモジュールにし、マイグレーションを含め、source map と PC のパスと環境の値を残さない', async () => {
    const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
    const site = await buildSite({
      'astro.config.ts': config("{ origins: ['https://www.example.com'], reviewed: [{ problem: 'eval', code: 'new Function(source)', reason: '試験' }], migrations: 'db' }"),
      'db/DATA/0001_init.sql': 'CREATE TABLE notes (id TEXT PRIMARY KEY);',
      'src/lib/empty.wasm': wasm,
      'src/lib/old.cjs': 'const load = (n) => require(n); module.exports = { load, one: 1 };',
      'src/pages/cjs.ts': "import old from '../lib/old.cjs'; export const GET = () => new Response(String(old.one));",
      'src/pages/w.ts': "import m from '../lib/empty.wasm?module';\nimport n from '../lib/empty.wasm';\n"
        + 'export const GET = () => new Response(String(new WebAssembly.Instance(m) && m === n));\n'
        + 'export const POST = async ({ request }) => { const source = await request.text(); return new Response(String(new Function(source)())); };',
    });
    try {
      expect([site.output, site.ok]).toEqual([site.output, true]);
      expect(site.output).toContain('reviewed (build check only): [eval] new Function(source) (試験)');
      const build = siteBuildOf(JSON.parse(readFileSync(join(site.dist, 'tunasand-build.json'), 'utf8')))!;
      const targets = { values: [], localPaths: [homedir()] };
      const { artifact, findings } = await buildArtifact({ dir: site.dist, build, manifestVersion: 1, targets });
      expect(findings).toEqual([]);
      expect(artifact!.index.modules.filter((m) => m.type === 'wasm')).toMatchObject([{ bytes: 8 }]);
      expect(artifact!.index.migrations).toMatchObject([{ database: 'DATA', name: '0001_init.sql' }]);
      // ページを分けたまま、Node の require を足さない
      expect(artifact!.index.modules.some((m) => m.path.includes('/w_'))).toBe(true);
      expect(readdirSync(join(site.dist, 'server'), { recursive: true, encoding: 'utf8' }).some((n) => n.endsWith('.map'))).toBe(false);
    } finally {
      site.remove();
    }
  }, 60_000);
});
