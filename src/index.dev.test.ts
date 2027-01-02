import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ASTRO, copySite, withAdapterPaths } from '../test/build.ts';

it('開発サーバーの要求に、設定の操作を渡すこと', async () => {
  const { root, remove } = copySite();
  writeFileSync(join(root, 'astro.config.ts'), withAdapterPaths(`import tunasand from '../../src/index.ts';
const operations = {
  call: async (name) => (name === 'site.values.get' ? { value: '記録' } : null),
  open: async () => new Response(null, { status: 404 }),
  fetch: async () => { throw new Error('denied'); },
  log: async () => {},
};
export default { output: 'server', session: false, devToolbar: { enabled: false }, adapter: tunasand({ operations }) };
`));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:VITE|VITEST|NODE_ENV|NODE_OPTIONS)/.test(name)));
  const child = spawn(process.execPath, [ASTRO, 'dev', '--root', root, '--port', '0', '--host', '127.0.0.1'],
    { env: { ...env, ASTRO_TELEMETRY_DISABLED: '1', NO_COLOR: '1' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d: Buffer) => { output += d.toString('utf8'); });
  try {
    const url = await expect.poll(() => /http:\/\/127\.0\.0\.1:\d+/.exec(output)?.[0], { timeout: 40_000 }).toBeTruthy()
      .then(() => /http:\/\/127\.0\.0\.1:\d+/.exec(output)![0], () => { throw new Error(output); });
    const response = await fetch(`${url}/`);
    expect([response.status, await response.text()]).toEqual([200, expect.stringContaining('<li>記録</li>')]);
  } finally {
    const closed = new Promise((done) => { child.once('close', done); });
    child.kill();
    await closed;
    remove();
  }
}, 90_000);
