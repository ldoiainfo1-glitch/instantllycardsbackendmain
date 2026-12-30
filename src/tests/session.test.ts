process.env.JWT_SECRET = 'a';
process.env.JWT_REFRESH_SECRET = 'b';

import jwt from 'jsonwebtoken';

const db = {
  refreshToken: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn(), deleteMany: jest.fn() },
  userRole: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
  user: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn() },
  businessCard: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  notification: { create: jest.fn().mockResolvedValue({}) },
  $queryRaw: jest.fn().mockResolvedValue([]),
  $transaction: jest.fn(),
};
jest.mock('../utils/prisma', () => ({ __esModule: true, default: db }));
jest.mock('../services/socketService', () => ({ getIO: () => null }));

import { refresh, signup } from '../controllers/authController';
import { updateCard } from '../controllers/businessCardController';
import { matchContacts } from '../controllers/userController';
import { normalizePhone } from '../utils/phone';

const reply = () => {
  const res: any = { statusCode: 200 };
  res.status = jest.fn((code: number) => ((res.statusCode = code), res));
  res.json = jest.fn();
  return res;
};

it('renews a live session whose token has expired, keeping the old token for a while', async () => {
  const old = jwt.sign({ userId: 1, roles: [], exp: 1 }, 'b');
  db.refreshToken.findFirst.mockResolvedValue({ id: 3, expires_at: new Date(Date.now() + 1000) });

  const res = reply();
  await refresh({ body: { refreshToken: old } } as any, res);

  expect(res.statusCode).toBe(200);
  const kept = db.refreshToken.updateMany.mock.calls[0][0];
  expect(kept.where).toEqual({ id: 3 });
  expect(kept.data.expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
});

it('checks every contact, however the number is written', async () => {
  const phones = Array.from({ length: 900 }, (_, i) => String(7000000000 + i));
  await matchContacts({ body: { phones: [...phones, '+91 98765-43210'] } } as any, reply());

  const asked: string[] = db.$queryRaw.mock.calls[0][1];
  expect(asked).toHaveLength(901);
  expect(asked).toContain('9876543210');
});

it('stores a phone typed with spaces as plain digits', () => {
  expect(normalizePhone('+91 98765-43210')).toBe('9876543210');
});

it('gives a new account a draft card with its name and number', async () => {
  db.$transaction.mockImplementation((work: any) => work(db));
  db.user.create.mockImplementation(async ({ data }: any) => ({ id: 8, ...data }));

  const res = reply();
  await signup({ body: { phone: '919876543210', password: 'secret1', name: 'Asha' } } as any, res);

  expect(res.statusCode).toBe(201);
  expect(db.businessCard.create.mock.calls[0][0].data).toMatchObject({
    user_id: 8, full_name: 'Asha', phone: '9876543210', personal_country_code: '+91', is_default: true, approval_status: 'draft',
  });
});

it('sends the starter card for approval once its owner edits it', async () => {
  db.businessCard.findUnique.mockResolvedValue({ id: 4, user_id: 8, approval_status: 'draft' });

  await updateCard({ params: { id: '4' }, body: { company_name: 'Asha Traders' }, user: { userId: 8, roles: [] } } as any, reply());

  expect(db.businessCard.update.mock.calls[0][0].data).toEqual({ company_name: 'Asha Traders', approval_status: 'pending' });
});
