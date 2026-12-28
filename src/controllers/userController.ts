import { Response } from 'express';
import prisma from '../utils/prisma';
import { AuthRequest } from '../middleware/auth';
import { paramInt } from '../utils/params';
import { jsonSafe } from '../utils/serialize';

export async function getProfile(req: AuthRequest, res: Response): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { profile: true, user_roles: true },
    omit: { password_hash: true } as any,
  });
  if (!user) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(jsonSafe(user));
}

export async function updateProfile(req: AuthRequest, res: Response): Promise<void> {
  const { name, about, gender, profile_picture, phone } = req.body;
  const userId = req.user!.userId;
  const updateData: any = { name, about, gender, profile_picture };

  if (phone) {
    const normalizedPhone = String(phone).trim();
    const existing = await prisma.user.findFirst({
      where: { phone: normalizedPhone, id: { not: userId } },
    });
    if (existing) {
      res.status(409).json({ error: 'Phone already in use' });
      return;
    }
    updateData.phone = normalizedPhone;
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: updateData,
  });

  await prisma.profile.upsert({
    where: { user_id: user.id },
    create: {
      user_id: user.id,
      full_name: name,
      avatar_url: profile_picture,
      bio: about,
      phone: phone ? String(phone).trim() : undefined,
    },
    update: {
      full_name: name,
      avatar_url: profile_picture,
      bio: about,
      phone: phone ? String(phone).trim() : undefined,
    },
  });

  res.json({ message: 'Profile updated' });
}

export async function updatePushToken(req: AuthRequest, res: Response): Promise<void> {
  const { pushToken } = req.body;
  const userId = req.user!.userId;
  console.log(`[updatePushToken] userId=${userId} token=${pushToken ?? 'MISSING'}`);

  if (!pushToken || typeof pushToken !== 'string') {
    console.warn('[updatePushToken] rejected: pushToken missing or not string');
    res.status(400).json({ error: 'pushToken is required' });
    return;
  }

  // Only accept Expo push tokens
  if (!pushToken.startsWith('ExponentPushToken[')) {
    console.warn('[updatePushToken] rejected: bad format:', pushToken.slice(0, 30));
    res.status(400).json({ error: 'Invalid push token format' });
    return;
  }

  await prisma.user.update({
    where: { id: userId },
    data: { push_token: pushToken, push_token_updated_at: new Date() },
  });

  res.json({ message: 'Push token updated' });
}

export async function getUserById(req: AuthRequest, res: Response): Promise<void> {
  const userId = paramInt(req.params.id);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true, user_roles: true, business_cards: { take: 5 } },
    omit: { password_hash: true } as any,
  });
  if (!user) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(jsonSafe(user));
}

export async function getUserByPhone(req: AuthRequest, res: Response): Promise<void> {
  const { phone } = req.params;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 10) { res.status(400).json({ error: 'Invalid phone number' }); return; }
  const last10 = digits.slice(-10);
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { phone: last10 },
        { phone: `+91${last10}` },
        { phone: `91${last10}` },
      ],
    },
    select: { id: true, name: true },
  });
  if (!user) { res.status(404).json({ error: 'User not found' }); return; }
  res.json({ id: user.id, name: user.name });
}
export async function getUserLocation(req: AuthRequest, res: Response): Promise<void> {
  const location = await prisma.userLocation.findUnique({
    where: { user_id: req.user!.userId },
  });
  res.json(jsonSafe(location ?? {}));
}

export async function upsertUserLocation(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.userId;
  const data: any = {};
  if (req.body?.current_location !== undefined) data.current_location = req.body.current_location;
  if (req.body?.address !== undefined) data.address = req.body.address;
  if (req.body?.accuracy !== undefined) data.accuracy = req.body.accuracy;
  if (req.body?.radius !== undefined) data.radius = req.body.radius;
  if (req.body?.is_location_enabled !== undefined) data.is_location_enabled = Boolean(req.body.is_location_enabled);
  if (req.body?.share_location_with !== undefined) data.share_location_with = String(req.body.share_location_with);
  data.last_updated = new Date();

  const location = await prisma.userLocation.upsert({
    where: { user_id: userId },
    create: { user_id: userId, ...data },
    update: data,
  });

  res.json(jsonSafe(location));
}

export async function matchContacts(req: AuthRequest, res: Response): Promise<void> {
  const { phones } = req.body;
  if (!Array.isArray(phones) || phones.length === 0) {
    res.status(400).json({ error: 'phones array required' });
    return;
  }

  // Compare the last 10 digits, so "+91 98765-43210" and "09876543210" both match.
  // The cap only guards against abuse; phone books with thousands of numbers are normal.
  const cleaned = [...new Set(
    phones.slice(0, 20000)
      .map((p: any) => String(p).replace(/\D/g, '').slice(-10))
      .filter((p: string) => p.length >= 7)
  )];

  if (cleaned.length === 0) {
    res.json([]);
    return;
  }

  const users = await prisma.$queryRaw<{ id: number; name: string | null; phone: string; profile_picture: string | null }[]>`
    SELECT id, name, phone, profile_picture FROM "User"
    WHERE RIGHT(REGEXP_REPLACE(phone, '[^0-9]', '', 'g'), 10) = ANY(${cleaned})
      -- Deleted accounts keep a placeholder like "deleted_12_170..." instead of a number.
      AND phone ~ '^[+0-9 ().-]+$'`;

  console.log(`[matchContacts] ${cleaned.length} numbers checked, ${users.length} on the app`);

  res.json(users);
}

export async function deleteMe(req: AuthRequest, res: Response): Promise<void> {
  const userId = req.user!.userId;
  try {
    const anonymized = `deleted_${userId}_${Date.now()}`;
    await prisma.$transaction(async (tx) => {
      // Revoke all sessions
      await tx.refreshToken.deleteMany({ where: { user_id: userId } });
      // Remove profile record
      await tx.profile.deleteMany({ where: { user_id: userId } });
      // Remove roles
      await tx.userRole.deleteMany({ where: { user_id: userId } });
      // Anonymize personal data (soft delete — preserves referential integrity)
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `${anonymized}@deleted.invalid`,
          phone: anonymized,
          name: null,
          about: null,
          profile_picture: null,
          password_hash: null,
        },
      });
    });
    console.log(`[DELETE-ACCOUNT] Anonymized userId: ${userId}`);
    res.json({ message: 'Account deleted' });
  } catch (err) {
    console.error('[DELETE-ACCOUNT] Failed', err);
    res.status(500).json({ error: 'Failed to delete account' });
  }
}

