/* @tunasand/astro の入口 image: 実行のときの画像の処理（変換せず、同梱の元のファイルをそのまま指す）
   変換は、事前に描画するページのビルドのときだけ（アダプターがビルドの処理を別に指定する） */

type Imported = Readonly<{ src: string; width: number; height: number; format: string }>;
type Options = Readonly<{ src: string | Imported; width?: number; height?: number; [key: string]: unknown }>;

const DROPPED = ['src', 'format', 'quality', 'densities', 'widths', 'formats', 'layout', 'fit', 'position', 'priority', 'inferSize', 'background', 'kernel'];

const service = {
  getURL: ({ src }: Options): string => (typeof src === 'string' ? src : src.src),
  getHTMLAttributes: (options: Options): Record<string, unknown> => {
    const { src, width, height } = options;
    const natural = typeof src === 'string' ? null : src;
    return {
      ...Object.fromEntries(Object.entries(options).filter(([k]) => !DROPPED.includes(k))),
      width: width ?? (natural && (height ? Math.round((height * natural.width) / natural.height) : natural.width)) ?? undefined,
      height: height ?? (natural && (width ? Math.round((width * natural.height) / natural.width) : natural.height)) ?? undefined,
      loading: options.loading ?? 'lazy',
      decoding: options.decoding ?? 'async',
    };
  },
};

export default service;

/** 画像の変換の経路（持たない） */
export const GET = (): Response => new Response(null, { status: 404 });
