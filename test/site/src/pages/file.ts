import type { APIRoute } from 'astro';
import { operations } from '@tunasand/sdk/site/operations';

export const GET: APIRoute = () => operations().open('files.static', { path: '/data.txt' });
export const POST: APIRoute = async ({ request }) => Response.json({ got: await request.text() });
