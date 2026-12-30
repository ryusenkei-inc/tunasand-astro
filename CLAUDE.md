# tunasand-astro

`@tunasand/astro`（npm）の公開のリポ。導入先の Astro のサイトを Tunasand のコードとしてビルドするアダプター。使い方は README.md。

## 方針

- 本体（非公開のリポ）のコードを読まない。読むのは公開の`@tunasand/sdk`（npm）の入口だけ。`peerDependencies`の幅は、このパッケージが読む SDK の入口が変わらない版まで
- `devDependencies`の`@tunasand/sdk`は、`peerDependencies`の幅の下限の版に固定する（`src/peer.test.ts`が確かめる）。幅の下限を上げるときは、`devDependencies`も合わせる
- 入口は`package.json`の`exports`が正。入口を足す、改名する、消すときは`exports`、`publishConfig.exports`、`tsdown.config.ts`の`entry`、README の入口の表を揃える。入口のファイルは同じディレクトリに置く（アダプターが`server`と`image`をファイルの場所で Astro に渡す）
- 版は`0.x`。互換を切る変更はマイナーで出す。版は`@tunasand/sdk`と揃えず、このパッケージの変更で上げる
- 公開の内容に、導入先の名前、内部のホスト名、非公開のリポの文書や経路を書かない（コメントと文書を含む）。規則は`scripts/lib/dist-rules.ts`、値は`scripts/dist-rules.config.json`
- 道具は`mise.toml`で宣言し、全体の設定とPCに入っている道具に頼らない
- CHANGELOGは持たない。変更はコミットとリリースのタグで追う

## コマンド

- `mise install`、`pnpm install`
- `pnpm typecheck`: `tsc`（ソースと設定）
- `pnpm test`: vitest。試験は対象と同じディレクトリの`*.test.ts`、名前は期待値の文（「〜こと」）。`test/site`のサイトを Astro で実際にビルドする（数十秒かかる）
- `pnpm build`: tsdown、`scripts/check-dist.ts`（dist の外部の依存、秘密と内部の情報、包みのファイル）
- `pnpm check:pack`: `pnpm pack`の包みの中身の検査（ビルドの後）

## 公開

- タグ`v<版>`を`main`の先頭に打つ（`package.json`の`version`と同じ）。`.github/workflows/publish.yaml`が検査して、npmのtrusted publishingとprovenanceで公開する。トークンは持たない
- npmのtrusted publisherは、このリポの`publish.yaml`に登録する（オーナーの操作）

## 書き方

- ソフトウェアの用語で書く。比喩、経緯、人名は書かない
- 和文と英数字の間にスペースを入れない
- コメントは最小限。意図は名前で表す
- READMEは英語で使う人向け。リポの中の文書とコメントは日本語の常体

## Git

- コミットはConventional Commitsのタイトル1行（例: `feat: 〇〇を追加`）。本文とトレーラーは付けない
- addは変更したファイルをパスで指定する（`git add -A`と`git add .`は使わない）
- force pushしない。push後の修正は追加のコミットで行う
