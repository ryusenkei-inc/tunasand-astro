import type { SiteHandlers } from '../../../src/server.ts';
import { operations } from '@tunasand/sdk/site/operations';

export const schedule: SiteHandlers['schedule'] = async ({ name }) => ({ ok: (await operations().call('site.values.get', { key: name })).value === name });
export const event: SiteHandlers['event'] = () => ({ ok: false });
