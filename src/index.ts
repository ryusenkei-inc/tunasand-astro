/// <reference types="node" />
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { CodeOperations } from '@tunasand/sdk/app/code';
import { provideOperations } from '@tunasand/sdk/site/operations';
import { BUILD_FILE, sitePathOf, type Reviewed, type SiteBuild, type SiteBuildRules } from '@tunasand/sdk/app/build';
import type { AstroIntegration, AstroUserConfig } from 'astro';

/* @tunasand/astro の入口: サイトを Tunasand のコードとしてビルドする Astro のアダプター（Node、ビルドと開発だけ）
   ビルドの出力の場所と、静的ファイルの URL の対応を tunasand-build.json に書く。検査と成果物の作成は tunasand site build */

export type TunasandOptions = Readonly<{
  /** 要求のほかの種類の処理を export するモジュール（event、check、schedule。サイトのルートからのパス） */
  handlers?: string;
  /** 開発サーバーの操作（CodeOperations）。ビルドには入らない */
  operations?: CodeOperations;
  /** 成果物に含めてはいけないオリジン（公開の段階で変わるもの。成果物には入らない） */
  origins?: readonly string[];
  /** 要求の間に通らないことを確かめた、ライブラリの式 */
  reviewed?: readonly Reviewed[];
  /** サイトのデータベースのマイグレーションのディレクトリ（サイトのルートからのパス。中は `<データベースの宣言の名前>/<番号>_<名前>.sql`） */
  migrations?: string;
  /** 経路の規則（パスごとのヘッダー、転送、メディア。ホスティングが静的ファイルとコードの応答に当てる。形は tunasand-build.json の rules） */
  rules?: SiteBuildRules;
}>;

type VitePlugin = Extract<NonNullable<NonNullable<AstroUserConfig['vite']>['plugins']>[number], { name: string }>;

const NAME = '@tunasand/astro';
/** ビルドの出力の中の、マイグレーションの複写の先 */
const MIGRATIONS = 'migrations';
const ENTRY = 'virtual:tunasand/entry';
/** 隣の入口のファイル（ビルドの前は .ts、公開の形は .js） */
const sibling = (name: string) => fileURLToPath(new URL(`./${name}${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`, import.meta.url)).split(sep).join('/');
/** SDK のソースか dist のディレクトリ（async_hooks を読んでよいモジュールの場所） */
const SDK_DIR = dirname(dirname(createRequire(import.meta.url).resolve('@tunasand/sdk/site/operations'))).split(sep).join('/');
const SHARP = 'astro/assets/services/sharp';
const MODULE = /\.(?:wasm|bin)(?:\?module)?$/;
const MARK = 'tunasand-module:';

const fromOf = (id: string) => `from ${JSON.stringify(id)};`;

/**
 * 統合ごとの、リクエストの処理の間に通らない式（tunasand-build.json の known。サイトの reviewed に書かなくてよい）
 * - @astrojs/react: renderToReadableStream のない React だけが node:stream を読む
 *   ビルドの条件 worker の react-dom/server は renderToReadableStream を持つ
 */
const KNOWN_INTEGRATION_CODE: Readonly<Record<string, readonly Reviewed[]>> = {
  '@astrojs/react': [{ problem: 'node_import', code: '"node:stream")', reason: '@astrojs/react: renderToReadableStream があれば通らない' }],
};

/** 入口のモジュール */
const entryPlugin = (handlers: string | null): VitePlugin => ({
  name: 'tunasand:entry',
  resolveId: (id) => (id === ENTRY ? `\0${ENTRY}` : null),
  load: (id) => (id !== `\0${ENTRY}` ? null : [
    `import { createApp } ${fromOf('astro/app/entrypoint')}`,
    `import { siteCode } ${fromOf(sibling('server'))}`,
    handlers ? `import * as handlers ${fromOf(handlers)}` : 'const handlers = {};',
    'export default siteCode(createApp(), handlers);',
  ].join('\n')),
});

/** コードが import する .wasm と .bin（サーバーのコードでは別のモジュールにし、開発と事前の描画では、その場で読む） */
function modulesPlugin(): VitePlugin {
  let building = false;
  return {
    name: 'tunasand:modules',
    enforce: 'pre',
    configResolved: (config) => { building = config.command === 'build'; },
    async resolveId(id, importer) {
      if (!MODULE.test(id) || this.environment.name === 'client') return null;
      const found = await this.resolve(id.replace(/\?module$/, ''), importer, { skipSelf: true });
      if (!found) return null;
      const file = found.id.replace(/\?.*$/, '');
      if (!building || this.environment.name !== 'ssr') return `${file}?tunasand-module`;
      const source = readFileSync(file);
      const ref = this.emitFile({ type: 'asset', name: basename(file), fileName: `modules/${digestName(file, source)}`, source });
      return { id: `${MARK}${this.getFileName(ref)}`, external: true };
    },
    load(id) {
      if (!id.endsWith('?tunasand-module')) return null;
      const file = id.slice(0, id.lastIndexOf('?'));
      const bytes = `Uint8Array.from(atob(${JSON.stringify(readFileSync(file).toString('base64'))}), (c) => c.charCodeAt(0))`;
      return `export default ${file.endsWith('.wasm') ? `new WebAssembly.Module(${bytes})` : `${bytes}.buffer`};`;
    },
    renderChunk(code, chunk) {
      if (!code.includes(MARK)) return null;
      return { code: code.replace(/tunasand-module:([^'"`]+)/g, (_, to: string) => {
        const path = posix.relative(posix.dirname(chunk.fileName), to);
        return path.startsWith('.') ? path : `./${path}`;
      }), map: null };
    },
  };
}

/** 内容で決まるファイル名 */
function digestName(file: string, source: Uint8Array): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of source) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  const name = basename(file).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_');
  return `${hash.toString(16).padStart(16, '0')}-${name}`;
}

/** サイトのコードが SDK を通さずに async_hooks を使うことを拒む */
const hooksPlugin = (): VitePlugin => ({
  name: 'tunasand:async-hooks',
  enforce: 'pre',
  resolveId(id, importer) {
    if (!/^(?:node:)?async_hooks$/.test(id)) return null;
    const own = importer?.split('?')[0]!.split(sep).join('/') ?? '';
    if (own.includes('/node_modules/') || own.startsWith(`${SDK_DIR}/`)) return null;
    return this.error(`${NAME}: ${importer} imports ${id}. Use scopedValue() of @tunasand/sdk/site/operations`);
  },
});

/** Astro の、埋め込まれた鍵を読む文 */
const KEY_LINE = 'const key = decodeKey(serializedManifest.key);';
const NO_KEY = "const key = Promise.reject(new Error('server_islands_unsupported')); key.catch(() => {});";

/** サーバーの島を拒み、その鍵を読まないコードにする（鍵は、暗号にも復号にも使えない） */
function islandsPlugin(): VitePlugin & Readonly<{ removed: () => boolean }> {
  let hasIslands: (() => boolean) | undefined;
  let building = false;
  const patched = new Set<string>();
  return {
    name: 'tunasand:server-islands',
    removed: () => patched.has('ssr'),
    configResolved(config) {
      building = config.command === 'build';
      const { api } = config.plugins.find((p) => p.name === 'astro:server-islands') ?? {};
      hasIslands = (api as { hasServerIslands?: () => boolean } | undefined)?.hasServerIslands;
    },
    transform(code, id) {
      if (!building || !id.split('?')[0]!.endsWith('/astro/dist/core/app/manifest.js')) return null;
      if (!code.includes(KEY_LINE)) return this.error(`${NAME}: this version of Astro reads the server island key in an unknown way. Use a supported version`);
      patched.add(this.environment.name);
      return { code: code.replace(KEY_LINE, NO_KEY), map: null };
    },
    buildEnd() {
      if (!building || this.environment.name === 'client') return;
      if (!hasIslands) this.error(`${NAME}: this version of Astro does not tell whether server islands are used. Use a supported version`);
      if (hasIslands()) this.error(`${NAME}: server islands are not supported. Remove server:defer`);
    },
  };
}

/** PC のパスを、ファイル名のハッシュを決める前に替える */
const pathsPlugin = (): VitePlugin => {
  let root = '';
  return {
    name: 'tunasand:local-paths',
    enforce: 'post',
    apply: 'build',
    configResolved: (config) => { root = resolve(config.root); },
    // 元のファイルの場所を書く注釈は、ファイル名のハッシュに入る
    options: (given) => ({ ...given, experimental: { ...given.experimental, attachDebugInfo: 'none' } }),
    renderChunk(code) {
      const clean = this.environment.name === 'prerender' ? code : withoutLocalPaths(code, root);
      return clean === code ? null : { code: clean, map: null };
    },
  };
};

const filesUnder = (dir: string, prefix = ''): string[] => readdirSync(`${dir}/${prefix}`, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? filesUnder(dir, `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));

/** 事前に描画したページの URL のパス（SDK の正規の形。正規にできなければ null） */
const pagePathOf = (pathname: string) => sitePathOf(`/${pathname.replace(/^\/+|\/+$/g, '')}`);

/** 事前に描画したページのファイルと、その URL のパス */
export function prerenderedPages(files: readonly string[], pathnames: readonly string[]): Record<string, string> {
  const paths = new Set(pathnames.map(pagePathOf));
  return Object.fromEntries(files.flatMap((file) => {
    if (!file.endsWith('.html')) return [];
    const path = pagePathOf(`/${file}`.replace(/\.html$/, '').replace(/\/index$/, '') || '/');
    return path !== null && paths.has(path) ? [[file, path]] : [];
  }));
}

/** 成果物に残さない PC のパスと、代わりの名前（長いものから） */
function localPaths(root: string): readonly (readonly [string, string])[] {
  let top = root;
  for (let dir = root; dirname(dir) !== dir; dir = dirname(dir)) if (existsSync(join(dir, 'package.json'))) top = dir;
  return [[root, '/site'], [top, '/workspace'], [homedir(), '/home']];
}

/** ビルドした PC のパス（利用者の名前を含む）を、固定の名前に替える */
export const withoutLocalPaths = (code: string, root: string): string => localPaths(root).reduce((text, [dir, name]) => (dir.length < 4 ? text
  : text.replaceAll(pathToFileURL(dir).href, `file://${name}`).replaceAll(dir.split(sep).join('/'), name).replaceAll(dir.replaceAll('\\', '\\\\'), name).replaceAll(dir, name)), code);

const refused = (what: string, fix: string) => new Error(`${NAME}: ${what}. ${fix}`);

/** Tunasand のアダプター */
export default function tunasand({ handlers, operations, origins, reviewed, migrations, rules }: TunasandOptions = {}): AstroIntegration {
  let outDir = '';
  let root = '';
  let build!: Readonly<{ client: URL; server: URL; serverEntry: string; assets: string }>;
  let trailingSlash = '';
  let key = '';
  let known: readonly Reviewed[] = [];
  const islands = islandsPlugin();
  return {
    name: NAME,
    hooks: {
      'astro:config:setup': ({ command, config, updateConfig }) => {
        const own = handlers === undefined ? null : fileURLToPath(new URL(handlers, config.root)).split(sep).join('/');
        updateConfig({
          vite: {
            plugins: [entryPlugin(own), modulesPlugin(), hooksPlugin(), islands, pathsPlugin()],
            // Node の require を足さない。ページは分けたままにする（起動のときに全部を評価しない）
            ...(command === 'build' && { ssr: { target: 'webworker' }, environments: {
              ssr: { resolve: { noExternal: true, conditions: ['worker', 'module', 'import', 'default'] }, build: { sourcemap: false, rolldownOptions: { output: { codeSplitting: true } } } },
            } }),
          },
          ...(command === 'build' && 'entrypoint' in config.image.service && config.image.service.entrypoint === SHARP && { image: {
            service: { build: config.image.service, runtime: { entrypoint: sibling('image') } },
            endpoint: { entrypoint: sibling('image') },
          } }),
        } as Parameters<typeof updateConfig>[0]);
      },
      'astro:config:done': ({ config, setAdapter }) => {
        setAdapter({
          name: NAME,
          entrypointResolution: 'auto',
          serverEntrypoint: ENTRY,
          adapterFeatures: { buildOutput: 'server', middlewareMode: 'classic' },
          supportedAstroFeatures: {
            staticOutput: 'stable', hybridOutput: 'stable', serverOutput: 'stable', i18nDomains: 'unsupported', envGetSecret: 'unsupported',
            sharpImageService: { support: 'limited', message: 'images are transformed only for prerendered pages', suppress: 'default' },
          },
        });
        ({ trailingSlash } = config);
        known = config.integrations.flatMap((i) => KNOWN_INTEGRATION_CODE[i.name] ?? []);
        outDir = fileURLToPath(config.outDir);
        root = resolve(fileURLToPath(config.root));
        build = config.build;
        if (config.session !== false) throw refused('sessions are not available', 'Set session: false');
        if (config.site !== undefined) throw refused('the origin must not be in the artifact', 'Remove site and read the origin from the request');
        if (config.base !== '/') throw refused('base is not supported', 'Remove base');
        if (migrations !== undefined && !statSync(resolve(root, migrations), { throwIfNoEntry: false })?.isDirectory()) {
          throw refused(`the migrations directory ${migrations} does not exist`, 'Set migrations to a directory under the site root');
        }
        const service = 'build' in config.image.service ? config.image.service.build : config.image.service;
        const entrypoint = (service as { entrypoint: string }).entrypoint;
        if (entrypoint !== SHARP && entrypoint !== 'astro/assets/services/noop') {
          throw refused(`image.service ${entrypoint} is not supported`, 'Images are transformed at build time by sharp. Remove image.service');
        }
      },
      'astro:server:setup': ({ server }) => {
        if (!operations) return;
        server.middlewares.use((_request, response, next) => {
          void provideOperations(operations, () => new Promise<void>((resolve) => {
            response.once('close', () => resolve());
            next();
          }));
        });
      },
      'astro:build:ssr': ({ manifest }) => {
        ({ key } = manifest);
        manifest.key = '';
      },
      'astro:build:done': ({ pages, logger }) => {
        const client = fileURLToPath(build.client);
        for (const dir of [client, fileURLToPath(build.server)]) {
          const left = filesUnder(dir).find((file) => key === '' || readFileSync(`${dir}/${file}`).includes(key));
          if (left !== undefined || !islands.removed()) throw refused(`the server island key could not be removed (${left})`, 'Use a supported version of Astro');
        }
        const prerendered = prerenderedPages(filesUnder(client), pages.map((p) => p.pathname));
        const errorOf = (status: string) => Object.values(prerendered).find((path) => path === `/${status}`);
        const plain = Object.values(prerendered).filter((path) => !['/', '/404', '/500'].includes(path));
        if (trailingSlash === 'always' && plain.length > 0) {
          throw refused(`prerendered pages cannot end with a slash (${plain[0]})`, "Set trailingSlash to 'never' or 'ignore'");
        }
        const server = fileURLToPath(build.server);
        for (const file of filesUnder(server).filter((f) => /\.m?js$/.test(f))) {
          const code = readFileSync(`${server}/${file}`, 'utf8');
          const clean = withoutLocalPaths(code, root);
          if (clean !== code) writeFileSync(`${server}/${file}`, clean);
        }
        for (const { problem, code, reason } of reviewed ?? []) logger.info(`reviewed (build check only): [${problem}] ${code} (${reason})`);
        // マイグレーションは、ビルドの出力の中に複写する（tunasand-build.json のパスは出力の外を指さない。消したファイルを残さない）
        if (migrations !== undefined) {
          rmSync(join(outDir, MIGRATIONS), { recursive: true, force: true });
          cpSync(resolve(root, migrations), join(outDir, MIGRATIONS), { recursive: true });
        }
        const under = (dir: string) => relative(outDir, dir).split(sep).join('/') || '.';
        const description: SiteBuild = {
          version: 1,
          entry: build.serverEntry,
          server: under(server),
          client: under(client),
          pages: prerendered,
          errors: Object.fromEntries(['404', '500'].flatMap((s) => (errorOf(s) ? [[s, errorOf(s)!]] : []))),
          immutable: [`/${build.assets}/`],
          ...(origins && { origins }),
          ...(reviewed && { reviewed }),
          ...(known.length > 0 && { known }),
          ...(migrations !== undefined && { migrations: MIGRATIONS }),
          ...(rules && { rules }),
        };
        writeFileSync(`${outDir}/${BUILD_FILE}`, `${JSON.stringify(description, null, 2)}\n`);
      },
    },
  };
}
