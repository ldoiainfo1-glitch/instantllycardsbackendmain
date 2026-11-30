import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { uploadToS3 } from '../utils/s3';
import { paramInt } from '../utils/params';
import { deleteAdCampaign } from './adminController';
import { AuthRequest } from '../middleware/auth';

// Handlers for the InstantllyAds portal (instantlly-ads). The portal was written for the legacy ads
// collection, so campaigns are exposed with the legacy field names (_id, phoneNumber, startDate, ...).

type Campaign = {
  id: number; title: string; phone: string | null; daily_budget: number;
  impressions: number; clicks: number; status: string; approval_status: string;
  start_date: Date; end_date: Date | null; created_at: Date; updated_at: Date;
  creative_url: string | null; creative_urls: string[];
  user?: { name: string | null; phone: string } | null;
};

const toPortalAd = (c: Campaign) => {
  const id = String(c.id);
  return {
    _id: id,
    id,
    title: c.title,
    adType: 'image' as const,
    phoneNumber: c.phone ?? '',
    startDate: c.start_date,
    endDate: c.end_date,
    priority: Math.round(c.daily_budget),
    impressions: c.impressions,
    clicks: c.clicks,
    status: c.status,
    approvalStatus: c.approval_status,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    uploadedBy: c.user?.phone ?? '',
    uploaderName: c.user?.name ?? '',
    // The portal builds image URLs from these ids -> /api/ads/image/:id/:type
    bottomImage: '',
    fullscreenImage: '',
    bottomImageGridFS: id,
    fullscreenImageGridFS: id,
    bottomImageId: id,
    fullscreenImageId: id,
    hasBottomVideo: false,
    hasFullscreenVideo: false,
  };
};

const include = { user: { select: { name: true, phone: true } } } as const;

export async function listAllPortalAds(_req: Request, res: Response): Promise<void> {
  const rows = await prisma.adCampaign.findMany({
    where: { approval_status: 'approved' },
    orderBy: { created_at: 'desc' },
    take: 1000,
    include,
  });
  res.json({ success: true, ads: rows.map(toPortalAd), total: rows.length });
}

export async function listPendingPortalAds(_req: Request, res: Response): Promise<void> {
  const rows = await prisma.adCampaign.findMany({
    where: { approval_status: 'pending' },
    orderBy: { created_at: 'desc' },
    take: 1000,
    include,
  });
  res.json({ success: true, ads: rows.map(toPortalAd), total: rows.length });
}

export async function getPortalAd(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  const row = Number.isFinite(id) ? await prisma.adCampaign.findUnique({ where: { id }, include }) : null;
  if (!row) {
    res.status(404).json({ success: false, message: 'Ad not found' });
    return;
  }
  res.json({ success: true, data: toPortalAd(row) });
}

export async function portalAdAnalytics(_req: Request, res: Response): Promise<void> {
  const now = new Date();
  const base = { approval_status: 'approved' };
  const [total, active, expired, sums] = await Promise.all([
    prisma.adCampaign.count({ where: base }),
    prisma.adCampaign.count({ where: { ...base, OR: [{ end_date: null }, { end_date: { gte: now } }] } }),
    prisma.adCampaign.count({ where: { ...base, end_date: { lt: now } } }),
    prisma.adCampaign.aggregate({ where: base, _sum: { impressions: true, clicks: true } }),
  ]);
  res.json({
    success: true,
    data: {
      totalAds: total,
      activeAds: active,
      expiredAds: expired,
      totalImpressions: sums._sum.impressions ?? 0,
      totalClicks: sums._sum.clicks ?? 0,
    },
  });
}

// Public: <img src> cannot send auth headers, so this redirects to the stored creative.
export async function portalAdImage(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  const row = Number.isFinite(id)
    ? await prisma.adCampaign.findUnique({ where: { id }, select: { creative_url: true, creative_urls: true } })
    : null;
  const urls = [row?.creative_url, ...(row?.creative_urls ?? [])].filter((u): u is string => !!u);
  const wantFull = req.params.type === 'fullscreen';
  const url =
    (wantFull ? urls.find((u) => /fullscreen/i.test(u)) : urls.find((u) => /bottom/i.test(u))) ?? urls[0];
  if (!url) {
    res.status(404).json({ message: 'Image not found' });
    return;
  }
  res.set('Cache-Control', 'public, max-age=300');
  res.redirect(302, url);
}

const parseDate = (value: unknown, endOfDay: boolean): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const d = new Date(`${value.slice(0, 10)}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

type Files = { [field: string]: Express.Multer.File[] };

const adOwnerId = async (): Promise<number | null> => {
  if (process.env.ADS_OWNER_USER_ID) return Number(process.env.ADS_OWNER_USER_ID);
  const admin = await prisma.user.findFirst({ where: { phone: 'admin' }, select: { id: true } });
  if (admin) return admin.id;
  const fallback = await prisma.user.findFirst({ where: { is_voucher_admin: true }, orderBy: { id: 'asc' }, select: { id: true } });
  return fallback?.id ?? null;
};

const upload = async (file: Express.Multer.File, folder: string, name: string) => {
  const ext = (file.originalname.split('.').pop() || 'jpg').toLowerCase();
  return uploadToS3(file.buffer, `${folder}/${name}.${ext}`, file.mimetype);
};

const isVideoRequest = (req: Request, files: Files) =>
  req.body?.bottomMediaType === 'video' || req.body?.fullscreenMediaType === 'video' ||
  !!files.bottomVideo || !!files.fullscreenVideo;

export async function createPortalAd(req: Request, res: Response): Promise<void> {
  const files = ((req as AuthRequest).files ?? {}) as Files;
  const { title, phoneNumber, startDate, endDate, priority } = req.body ?? {};
  const start = parseDate(startDate, false);
  const end = parseDate(endDate, true);

  if (isVideoRequest(req, files)) {
    res.status(400).json({ success: false, message: 'Video ads are not supported yet. Please upload images.' });
    return;
  }
  if (!title || !phoneNumber || !start || !end || end < start) {
    res.status(400).json({ success: false, message: 'Title, phone number and a valid start/end date are required' });
    return;
  }
  const bottom = files.bottomImage?.[0];
  const fullscreen = files.fullscreenImage?.[0];
  if (!bottom || !fullscreen) {
    res.status(400).json({ success: false, message: 'Both bottom and fullscreen images are required' });
    return;
  }
  const userId = await adOwnerId();
  if (!userId) {
    res.status(500).json({ success: false, message: 'No admin user available to own this ad' });
    return;
  }

  // Not under "ads/": the mobile app rewrites any URL containing "/ads/" to a path that does not exist.
  const folder = `ad-media/portal/${Date.now()}`;
  const [bottomUrl, fullscreenUrl] = await Promise.all([upload(bottom, folder, 'bottom'), upload(fullscreen, folder, 'fullscreen')]);

  const created = await prisma.adCampaign.create({
    data: {
      user_id: userId,
      title: String(title).trim(),
      ad_type: 'banner',
      creative_url: bottomUrl,
      creative_urls: [bottomUrl, fullscreenUrl],
      daily_budget: Number(priority) || 5,
      duration_days: Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000)),
      status: 'active',
      approval_status: 'approved',
      start_date: start,
      end_date: end,
      phone: String(phoneNumber).trim(),
    },
    include,
  });
  res.status(201).json({ success: true, data: toPortalAd(created) });
}

export async function updatePortalAd(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  const existing = Number.isFinite(id) ? await prisma.adCampaign.findUnique({ where: { id } }) : null;
  if (!existing) {
    res.status(404).json({ success: false, message: 'Ad not found' });
    return;
  }
  const files = ((req as AuthRequest).files ?? {}) as Files;
  if (isVideoRequest(req, files)) {
    res.status(400).json({ success: false, message: 'Video ads are not supported yet. Please upload images.' });
    return;
  }

  const { title, phoneNumber, startDate, endDate, priority } = req.body ?? {};
  const data: any = {};
  if (typeof title === 'string' && title.trim()) data.title = title.trim();
  if (typeof phoneNumber === 'string') data.phone = phoneNumber.trim();
  if (priority !== undefined && Number.isFinite(Number(priority))) data.daily_budget = Number(priority);
  const start = startDate ? parseDate(startDate, false) : null;
  const end = endDate ? parseDate(endDate, true) : null;
  if (startDate && !start) { res.status(400).json({ success: false, message: 'Invalid start date' }); return; }
  if (endDate && !end) { res.status(400).json({ success: false, message: 'Invalid end date' }); return; }
  if (start) data.start_date = start;
  if (end) data.end_date = end;

  const bottom = files.bottomImage?.[0];
  const fullscreen = files.fullscreenImage?.[0];
  if (bottom || fullscreen) {
    const folder = `ad-media/portal/${Date.now()}`;
    const current = existing.creative_urls ?? [];
    const curBottom = existing.creative_url ?? current[0];
    const curFull = current.find((u) => /fullscreen/i.test(u)) ?? current[1] ?? curBottom;
    const [newBottom, newFull] = await Promise.all([
      bottom ? upload(bottom, folder, 'bottom') : Promise.resolve(curBottom),
      fullscreen ? upload(fullscreen, folder, 'fullscreen') : Promise.resolve(curFull),
    ]);
    data.creative_url = newBottom;
    data.creative_urls = [newBottom, newFull].filter((u): u is string => !!u);
  }
  if (data.end_date && data.end_date >= new Date() && existing.status === 'completed') data.status = 'active';

  const updated = await prisma.adCampaign.update({ where: { id }, data, include });
  res.json({ success: true, data: toPortalAd(updated) });
}

export async function deletePortalAd(req: Request, res: Response): Promise<void> {
  const id = paramInt(req.params.id);
  if (!Number.isFinite(id) || !(await prisma.adCampaign.findUnique({ where: { id }, select: { id: true } }))) {
    res.status(404).json({ success: false, message: 'Ad not found' });
    return;
  }
  await deleteAdCampaign(req as unknown as AuthRequest, res);
}
