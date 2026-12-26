import request from 'supertest';
import express from 'express';

const create = jest.fn().mockResolvedValue({ id: 1 });
jest.mock('../utils/prisma', () => ({ __esModule: true, default: { businessCard: { create: (...a: any[]) => create(...a) } } }));
jest.mock('../middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: 7, roles: [] };
    next();
  },
}));
jest.mock('../services/socketService', () => ({ getIO: jest.fn() }));

import businessCardRoutes from '../routes/businessCards';

process.env.NODE_ENV = 'test';
const app = express();
app.use(express.json());
app.use('/api/cards', businessCardRoutes);

const photos = (n: number) => Array.from({ length: n }, (_, i) => `https://cdn.example.com/${i}.jpg`);

beforeEach(() => create.mockClear());

it('saves several business images on a card', async () => {
  const res = await request(app).post('/api/cards').send({ full_name: 'Shop', company_photos: photos(5) });

  expect(res.status).toBe(201);
  expect(create.mock.calls[0][0].data.company_photos).toEqual(photos(5));
});

it('rejects more than 10 images or non-text entries', async () => {
  const tooMany = await request(app).post('/api/cards').send({ full_name: 'Shop', company_photos: photos(11) });
  const notText = await request(app).post('/api/cards').send({ full_name: 'Shop', company_photos: [{ url: 'x' }] });

  expect(tooMany.status).toBe(422);
  expect(notText.status).toBe(422);
  expect(create).not.toHaveBeenCalled();
});
