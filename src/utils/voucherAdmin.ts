/**
 * Voucher creation is restricted to a single account (Rajesh Modi).
 * Keep this in sync with the mobile app
 * (`Instantlly-cards-main/apps/mobile/src/lib/voucherAdmin.ts`).
 */
import { Response, NextFunction, RequestHandler } from 'express';
import prisma from '../prismaClient';
import { AuthRequest } from '../middleware/auth';

export const VOUCHER_ADMIN_PHONE = '9867477227';
export const VOUCHER_ADMIN_NAME = 'Rajesh Modi';

export function normalizePhone(phone?: string | null): string {
  if (!phone) return '';
  return String(phone).replace(/\D/g, '');
}

/**
 * Returns true if the given phone matches the voucher-admin number,
 * accepting numbers stored with or without the country code.
 */
export function isVoucherAdminPhone(phone?: string | null): boolean {
  const digits = normalizePhone(phone);
  return !!digits && digits.endsWith(VOUCHER_ADMIN_PHONE);
}

/**
 * Express middleware: blocks voucher creation for everyone except the
 * voucher-admin account (matched by phone) and platform admins.
 * Must run AFTER `authenticate`.
 */
export const requireVoucherAdmin: RequestHandler = async (
  req,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authReq = req as AuthRequest;
  if (!authReq.user) {
    res.status(401).json({ error: 'Unauthenticated' });
    return;
  }

  // Platform admins bypass the restriction.
  if (authReq.user.roles?.includes('admin')) {
    next();
    return;
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: authReq.user.userId },
      select: { phone: true },
    });
    if (user && isVoucherAdminPhone(user.phone)) {
      next();
      return;
    }
  } catch (err) {
    res.status(500).json({ error: 'Failed to verify voucher permissions' });
    return;
  }

  res.status(403).json({
    error:
      `Voucher creation is restricted. Please contact ${VOUCHER_ADMIN_NAME} (+91${VOUCHER_ADMIN_PHONE}) to create a voucher.`,
    code: 'VOUCHER_CREATE_RESTRICTED',
    admin: { name: VOUCHER_ADMIN_NAME, phone: VOUCHER_ADMIN_PHONE },
  });
};
