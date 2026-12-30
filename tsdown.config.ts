import { defineConfig } from 'tsdown';

/* 公開の Astro のアダプターをビルド: @tunasand/sdk と astro は利用側で解決する（dependencies と peerDependencies）
   出力: ESM（dist/<入口>.js と型）、公開の前にルートの scripts/check-dist.ts で内容を検査
   - 入口のファイルは同じディレクトリに置く（アダプターが server と image をファイルの場所で Astro に渡す） */

export default defineConfig({
  entry: { index: 'src/index.ts', server: 'src/server.ts', image: 'src/image.ts' },
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  fixedExtension: false,
  dts: true,
  clean: true,
  sourcemap: false,
});
