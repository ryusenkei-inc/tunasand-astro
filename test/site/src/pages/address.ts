import type { APIRoute } from 'astro';

export const GET: APIRoute = (context) => {
  try {
    return new Response(context.clientAddress);
  } catch {
    return new Response('none');
  }
};
