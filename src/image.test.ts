import { describe, expect, it } from 'vitest';
import astroImage, { GET } from './image.ts';

describe('実行のときの画像', () => {
  const src = { src: '/_astro/a.png', width: 400, height: 200, format: 'png' };
  it('元のファイルを指し、縦横の比を保つ', () => {
    expect(astroImage.getURL({ src })).toBe('/_astro/a.png');
    expect(astroImage.getURL({ src: '/b.png' })).toBe('/b.png');
    expect(astroImage.getHTMLAttributes({ src, alt: 'x', format: 'webp', widths: [1] })).toEqual({ alt: 'x', width: 400, height: 200, loading: 'lazy', decoding: 'async' });
    expect(astroImage.getHTMLAttributes({ src, width: 100, loading: 'eager', decoding: 'sync' })).toEqual({ width: 100, height: 50, loading: 'eager', decoding: 'sync' });
    expect(astroImage.getHTMLAttributes({ src, height: 100 })).toMatchObject({ width: 200, height: 100 });
    expect(astroImage.getHTMLAttributes({ src: '/b.png' })).toMatchObject({ width: undefined, height: undefined });
    expect(GET().status).toBe(404);
  });
});
