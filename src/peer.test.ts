import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/* SDK の peer の幅の下限: 試験のビルド（test/build.ts）はこのパッケージの node_modules の SDK で走る。その版が幅の下限なら、ビルドの試験は下限の版の試験になる */

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')) as { version: string; peerDependencies?: Record<string, string> };

describe('SDK の peer の幅', () => {
  it('試験のビルドが読む SDK の版は、peer の幅の下限であること', () => {
    const range = json('../package.json').peerDependencies?.['@tunasand/sdk'] ?? '';
    const lower = /^>=(\d+\.\d+\.\d+) <\d+\.\d+\.\d+$/.exec(range)?.[1];
    expect(lower).toBeDefined();
    expect(json('../node_modules/@tunasand/sdk/package.json').version).toBe(lower);
  });
});
