import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/* 試験のサイト（test/site）の本物のビルド。写しは OS の一時のディレクトリに作り、終われば消す（リポの中に作らない）。
   依存（astro、@tunasand/sdk）はこのパッケージの node_modules へのリンクで解決し、アダプターの相対のパス（../../src/index.ts）は絶対のパスに替える */

const HERE = fileURLToPath(new URL('.', import.meta.url));
const PACKAGE = join(HERE, '..');
export const ASTRO = join(dirname(createRequire(import.meta.url).resolve('astro/package.json')), 'bin', 'astro.mjs');

/** アダプターの相対のパス（../../src/index.ts など）をこのパッケージの絶対のパスにする */
export const withAdapterPaths = (text: string): string =>
  text.replace(/(['"])(?:\.\.\/)+src\/(index|server|image)\.ts/g, (_all, quote: string, name: string) => `${quote}${join(PACKAGE, 'src', `${name}.ts`).replaceAll('\\', '/')}`);

/** 試験のサイトの写し。files は、写しに足すか替えるファイル */
export function copySite(files: Readonly<Record<string, string | Uint8Array>> = {}): Readonly<{ root: string; remove: () => void }> {
  const root = mkdtempSync(join(tmpdir(), 'tunasand-astro-site-'));
  cpSync(join(HERE, 'site'), root, { recursive: true, filter: (f) => !/[\\/](?:node_modules|\.astro|dist)$/.test(f) });
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(file.parentPath, file.name);
    if (file.isFile() && path.endsWith('.ts')) writeFileSync(path, withAdapterPaths(readFileSync(path, 'utf8')));
  }
  symlinkSync(join(PACKAGE, 'node_modules'), join(root, 'node_modules'), 'junction');
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), typeof content === 'string' ? withAdapterPaths(content) : content);
  }
  return { root, remove: () => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) };
}

export type BuiltSite = Readonly<{ root: string; dist: string; ok: boolean; output: string; remove: () => void }>;

/** files は、写しに足すか替えるファイル */
export async function buildSite(files: Readonly<Record<string, string | Uint8Array>> = {}, vars: Readonly<Record<string, string>> = {}): Promise<BuiltSite> {
  const { root, remove } = copySite(files);
  const output: string[] = [];
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:VITE|VITEST|NODE_ENV|NODE_OPTIONS)/.test(name)));
  const code = await new Promise<number | null>((done, fail) => {
    const child = spawn(process.execPath, [ASTRO, 'build', '--root', root], { env: { ...env, ...vars, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' } });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d: Buffer) => { output.push(d.toString('utf8')); });
    child.on('error', fail);
    child.on('close', done);
  });
  return { root, dist: `${root}${sep}dist`, ok: code === 0, output: output.join(''), remove };
}
