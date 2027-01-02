# @tunasand/astro

An adapter that builds an Astro site as code hosted by [Tunasand](https://tunasand.jp). The `tunasand site build` command of the `@tunasand/sdk` CLI sends the build output.

- ESM only, with bundled type declarations. Node 24 or later.
- Versions are `0.x`: a breaking change ships in a minor version.

## Install

`@tunasand/sdk` (`>=0.72.0 <1.0.0`) and `astro` (`>=7 <8`) are peer dependencies. The site depends on both.

```sh
npm install @tunasand/astro @tunasand/sdk astro
# or
pnpm add @tunasand/astro @tunasand/sdk astro
```

## Entry points

| Entry point | Contents |
| --- | --- |
| `@tunasand/astro` | The adapter (default export `tunasand`) and the option type `TunasandOptions` |
| `@tunasand/astro/server` | `siteCode`, read by the build entry module, and the type `SiteHandlers` for the other kinds of requests |
| `@tunasand/astro/image` | Image handling at run time (no transformation). The adapter puts it in the Astro configuration |

The version of this package changes with this package and is not aligned with `@tunasand/sdk`. The peer range reaches up to the versions that keep the SDK entry points this package reads.

## Configuration

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import tunasand from '@tunasand/astro';

export default defineConfig({ output: 'server', adapter: tunasand({ migrations: 'migrations' }) });
```

- `handlers`: a module (path from the site root) that exports the handlers of the other kinds of requests (`event`, `check`, `schedule`)
- `operations`: operations for the development server (`CodeOperations`: `call`, `open`, `fetch`, `log`). They are not part of the build
- `origins`: origins that the build output must not contain (values that change by release stage)
- `reviewed`: library expressions that were confirmed not to run between requests
- `migrations`: the directory of the site's database migrations (path from the site root; inside it `<database declaration name>/<number>_<name>.sql`). The adapter copies it into the build output and `tunasand site build` includes it in the artifact. Migrations are applied per database, in name order, before activation
- `rules` (`{ headers, redirects, media }`): path rules. They go into the artifact index and the hosting applies them without the site code. The limits are 100 header rules, 1000 redirects, 100 media rules, and 2048 characters per header value
  - `headers`: a list of `{ path, headers }`. A path is an exact match or ends with `/*` (everything below it). Header names are limited to an allowed list (`cache-control`, `content-disposition`, `content-security-policy`, `x-frame-options`, and others); values are printable ASCII. Write a non-ASCII file name like `` `inline; filename*=UTF-8''${encodeURIComponent(name)}` ``. `cache-control` applies only to static files and media; the code decides the headers of its own responses
  - `redirects`: a list of `{ path, to, status }`. `to` is a path inside the site (starts with `/`, not `//`) or an `https://` URL, and the rest of `/*` goes into `:splat`. The first matching rule answers, before files and code
  - `media`: a list of `{ path, collection, record, field }`. The published file that a file field of an environment record (slug or ID) points to is served at that path. When the file of the field is replaced and published in the workspace, the same URL serves the new file. The consent of the site code needs read access to that collection and to `files`

## Development

Tools are declared in `mise.toml`; the package manager is pinned by `packageManager`. The tests build the sites under `test/site` with Astro.

```sh
mise install
pnpm install
pnpm typecheck
pnpm test
pnpm build          # tsdown, then scripts/check-dist.ts
pnpm check:pack     # inspects the tarball made by pnpm pack
```

The tests run against the `@tunasand/sdk` version that is the lower bound of the peer range (`devDependencies` pins it, and `src/peer.test.ts` checks that).

A release is a tag `v<version>` on `main` whose version equals `package.json`; the workflow publishes with npm trusted publishing and provenance.

## License

MIT
