import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async ({ url }, next) => {
  const response = await next();
  if (url.pathname === '/stored') response.headers.set('cache-control', 'public, s-maxage=60');
  return response;
});
