import { Router, Request, Response } from 'express';
import prisma from '../utils/prisma';
import { isOwnMediaUrl } from '../utils/urlNormalizer';

// Serves ad creatives from the API host. The mobile app loads images from the same host it already
// talks to, and the path avoids "/ads/" (which the app rewrites to a URL that does not exist).
const router = Router();

const sniffType = (b: Buffer, fallback: string): string => {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b.subarray(0, 3).toString('ascii') === 'GIF') return 'image/gif';
  if (b.length > 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return fallback;
};

router.get('/ad/:id/:type', async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(404).end();
    return;
  }
  const row = await prisma.adCampaign.findUnique({ where: { id }, select: { creative_url: true, creative_urls: true } });
  const urls = [row?.creative_url, ...(row?.creative_urls ?? [])]
    .filter((u): u is string => !!u)
    .map((u) => u.split('#')[0])
    .filter(isOwnMediaUrl);
  const wantFull = req.params.type === 'fullscreen';
  const url = (wantFull ? urls.find((u) => /fullscreen/i.test(u)) : urls.find((u) => /bottom/i.test(u))) ?? urls[0];
  if (!url) {
    res.status(404).end();
    return;
  }

  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!upstream.ok) {
      res.status(502).end();
      return;
    }
    const body = Buffer.from(await upstream.arrayBuffer());
    res.set({
      'Content-Type': sniffType(body, upstream.headers.get('content-type') || 'image/jpeg'),
      'Cache-Control': 'public, max-age=86400',
    });
    res.send(body);
  } catch (err: any) {
    console.error('[media/ad] upstream fetch failed:', err?.message);
    res.status(502).end();
  }
});

export default router;
