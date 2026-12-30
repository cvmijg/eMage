import { ApiErrorCode, AspectRatio, GeneratedImage, GenerationSettings, GenRequest, Quality } from '../types';

export class AppError extends Error {
  constructor(public code: ApiErrorCode, message: string) {
    super(message);
  }
}

/** Sends a question to the server part of eMage (server/api.ts). */
export async function ask<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  let data: any;
  try {
    res = await fetch(`/api/${path}`, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    data = await res.json();
  } catch {
    throw new AppError('failed', 'The eMage server does not answer. Start the app with "npm run dev".');
  }
  if (!res.ok) throw new AppError(data?.error?.code ?? 'failed', data?.error?.message ?? `Error ${res.status}`);
  return data;
}

export interface CloudStatus {
  ready: boolean;
  code?: ApiErrorCode;
  message?: string;
}

export const cloudStatus = () =>
  ask<CloudStatus>('status').catch((e: AppError): CloudStatus => ({ ready: false, code: e.code, message: e.message }));

/* ---- Sizes and the free pictures of the day ---- */

// The free service counts at least one megapixel, so "fast" stays just below it.
const SIZES: Record<Quality, Record<AspectRatio, [number, number]>> = {
  fast: { '16:9': [1360, 768], '9:16': [768, 1360], '1:1': [1024, 1024] },
  best: { '16:9': [1920, 1088], '9:16': [1088, 1920], '1:1': [1440, 1440] },
};

export const REFERENCE_SIZE = 500; // Cloudflare wants references smaller than 512 x 512.
const MEGAPIXEL = 1024 * 1024;
const FREE_PER_DAY = 10000;

/** Neurons for one picture, from the Cloudflare price list (December 2026). */
export function costOf(quality: Quality, aspect: AspectRatio, references = 0): number {
  const [w, h] = SIZES[quality][aspect];
  const more = Math.max(0, (w * h) / MEGAPIXEL - 1);
  const input = (references * REFERENCE_SIZE ** 2) / MEGAPIXEL;
  return quality === 'fast' ? 104.2 + 104.2 * more + 21.48 * input : 1363.64 + 181.82 * more + 181.82 * input;
}

const USAGE_KEY = 'emage-usage';
const today = () => new Date().toISOString().slice(0, 10); // The free amount starts anew at 00:00 UTC.

function used(): number {
  try {
    const saved = JSON.parse(localStorage.getItem(USAGE_KEY) ?? '');
    return saved.day === today() ? saved.neurons : 0;
  } catch {
    return 0;
  }
}

const setUsed = (neurons: number) => localStorage.setItem(USAGE_KEY, JSON.stringify({ day: today(), neurons }));

/** About how many pictures are still free today. Only counts what this browser made. */
export const picturesLeft = (quality: Quality, aspect: AspectRatio, references = 0) =>
  Math.max(0, Math.floor((FREE_PER_DAY - used()) / costOf(quality, aspect, references)));

/* ---- Pictures ---- */

async function cloudImage(payload: GenRequest, quality: Quality, index: number): Promise<GeneratedImage> {
  const [width, height] = SIZES[quality][payload.aspect];
  const references = payload.references ?? [];
  try {
    const data = await ask<{ image: string; seed: number }>('image', {
      prompt: payload.prompt,
      width,
      height,
      quality,
      references,
      seed: payload.seed == null ? undefined : payload.seed + index,
    });
    setUsed(used() + costOf(quality, payload.aspect, references.length));
    return { index: index + 1, seed: data.seed, data_url: data.image };
  } catch (e) {
    if (e instanceof AppError && e.code === 'daily_limit') setUsed(Math.max(used(), FREE_PER_DAY - costOf('fast', '1:1') / 2));
    throw e;
  }
}

async function ownServer(payload: GenRequest, backendUrl: string): Promise<GeneratedImage[]> {
  if (!/^https?:\/\//.test(backendUrl)) throw new AppError('failed', 'The backend URL has to start with http:// or https://');
  const { references: _, ...rest } = payload;
  try {
    const res = await fetch(backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...rest, model_id: 'auto' }),
      signal: AbortSignal.timeout(300000),
    });
    if (!res.ok) throw new AppError('failed', `Your server answered with error ${res.status}.`);
    const data = await res.json();
    if (!data.results?.length) throw new AppError('failed', data.message || 'Your server sent no picture.');
    return data.results;
  } catch (e: any) {
    if (e instanceof AppError) throw e;
    throw new AppError('failed', e?.name === 'TimeoutError' ? 'Your server took longer than 5 minutes.' : `Your server at ${backendUrl} cannot be reached.`);
  }
}

/** Makes the pictures. If only some of them work, these come back together with a warning. */
export async function generateImages(
  payload: GenRequest,
  settings: Pick<GenerationSettings, 'engine' | 'quality' | 'backendUrl'>,
): Promise<{ images: GeneratedImage[]; warning?: string }> {
  if (settings.engine === 'own') return { images: await ownServer(payload, settings.backendUrl) };

  const count = payload.count ?? 1;
  const all = await Promise.allSettled(Array.from({ length: count }, (_, i) => cloudImage(payload, settings.quality, i)));
  const images = all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = all.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (!images.length && failed) throw failed.reason;
  return { images, warning: failed && `${images.length} of ${count} pictures are ready. ${failed.reason.message}` };
}
