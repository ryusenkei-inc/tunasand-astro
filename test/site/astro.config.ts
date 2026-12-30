import { defineConfig } from 'astro/config';
import tunasand from '../../src/index.ts';

export default defineConfig({
  output: 'server',
  session: false,
  trailingSlash: 'ignore',
  adapter: tunasand({ handlers: './src/handlers.ts' }),
});
