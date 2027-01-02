import request from 'supertest';
import express from 'express';

const db = {
  message: { create: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  chat: { findFirst: jest.fn(), update: jest.fn() },
  chatParticipant: { updateMany: jest.fn() },
  user: { findUnique: jest.fn() },
  group: { update: jest.fn(), findUnique: jest.fn() },
  groupMember: { findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  businessCard: { findUnique: jest.fn() },
  sharedCard: { findMany: jest.fn(), updateMany: jest.fn(), createMany: jest.fn() },
};
jest.mock('../prismaClient', () => ({ __esModule: true, default: db }));
jest.mock('../middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: 1, roles: [] };
    next();
  },
}));
const emit = jest.fn();
jest.mock('../services/socketService', () => ({ getIO: () => ({ to: () => ({ to: () => ({ emit }), emit }) }) }));
jest.mock('../utils/push', () => ({ sendExpoPushNotification: jest.fn() }));

process.env.CLOUDFRONT_HOST = 'cdn.example.com';
process.env.AWS_ACCESS_KEY_ID = 'AKIDEXAMPLE';
process.env.AWS_SECRET_ACCESS_KEY = 'secret';

import messageRoutes from '../routes/messages';
import uploadRoutes from '../routes/uploads';

const app = express();
app.use(express.json());
app.use('/api/messages', messageRoutes);
app.use('/api/uploads', uploadRoutes);

const FILE = 'https://cdn.example.com/chat-files/1/x/clip.mp4';
const send = (body: object) => request(app).post('/api/messages/send').send({ receiverId: 2, ...body });

beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockResolvedValue({ push_token: null });
  db.chat.findFirst.mockResolvedValue({ id: 5 });
  db.message.create.mockImplementation(async ({ data }: any) => ({ id: 9, ...data, sender: { id: 1, name: 'A' } }));
});

it('gives a one-time upload link for a chat file', async () => {
  const res = await request(app).post('/api/uploads/chat-file').send({ name: 'My Report.pdf', contentType: 'application/pdf', size: 1000 });

  expect(res.status).toBe(200);
  expect(res.body.fileUrl).toMatch(/^https:\/\/cdn\.example\.com\/chat-files\/1\/.+\/My_Report\.pdf$/);
  expect(res.body.uploadUrl).toContain('X-Amz-Signature=');
  expect(res.body.headers['Content-Disposition']).toBe('inline; filename="My_Report.pdf"');
});

it('rejects files over 100 MB and never serves web pages as web pages', async () => {
  const big = await request(app).post('/api/uploads/chat-file').send({ name: 'a.bin', size: 101 * 1024 * 1024 });
  const html = await request(app).post('/api/uploads/chat-file').send({ name: 'a.html', contentType: 'text/html', size: 5 });

  expect(big.status).toBe(413);
  expect(html.body.headers['Content-Type']).toBe('application/octet-stream');
  expect(html.body.headers['Content-Disposition']).toMatch(/^attachment/);
});

it('sends a video with its details and tells the other person in real time', async () => {
  const res = await send({ content: FILE, messageType: 'video', metadata: { name: 'clip.mp4', size: 10, call: { status: 'forged' } } });

  expect(res.status).toBe(201);
  expect(db.message.create.mock.calls[0][0].data).toMatchObject({ message_type: 'video', metadata: { name: 'clip.mp4', size: 10 } });
  expect(db.message.create.mock.calls[0][0].data.metadata.call).toBeUndefined();
  expect(emit).toHaveBeenCalledWith('message:new', expect.objectContaining({ id: 9 }));
});

it('only accepts media that was uploaded to chat storage', async () => {
  const res = await send({ content: 'https://evil.example.com/x.mp4', messageType: 'video' });

  expect(res.status).toBe(400);
  expect(db.message.create).not.toHaveBeenCalled();
});

it('quotes the replied message only from the same chat', async () => {
  db.message.findFirst.mockResolvedValue({ id: 3, sender_id: 2, message_type: 'text', content: 'Hello', sender: { name: 'B' } });

  await send({ content: 'Hi', replyToId: 3 });

  expect(db.message.findFirst.mock.calls[0][0].where).toMatchObject({ id: 3, chat_id: 5 });
  expect(db.message.create.mock.calls[0][0].data.metadata.replyTo).toEqual({ id: 3, senderId: 2, senderName: 'B', preview: 'Hello' });
});

it('lists a card posted in a group as sent to every other member', async () => {
  db.groupMember.findUnique.mockResolvedValue({ id: 1 });
  db.groupMember.findMany.mockResolvedValue([
    { user_id: 2, user: { name: 'B' } },
    { user_id: 3, user: { name: 'C' } },
  ]);
  db.group.findUnique.mockResolvedValue({ name: 'Expo' });
  db.businessCard.findUnique.mockResolvedValue({ id: 7, full_name: 'Asha' });
  db.user.findUnique.mockResolvedValue({ name: 'A' });
  db.sharedCard.findMany.mockResolvedValue([{ recipient_id: '2' }]);

  const res = await send({ receiverId: undefined, groupId: 4, messageType: 'card', content: JSON.stringify({ id: '7', full_name: 'Asha' }) });

  expect(res.status).toBe(201);
  expect(db.sharedCard.createMany.mock.calls[0][0].data).toEqual([
    expect.objectContaining({ card_id: 7, sender_id: '1', recipient_id: '3', message: 'Shared in group Expo' }),
  ]);
  expect(db.sharedCard.updateMany).toHaveBeenCalled();
  expect(emit).toHaveBeenCalledWith('card:shared', { sender_id: '1' });
});

it('lets only the sender delete a message for everyone', async () => {
  db.message.findUnique.mockResolvedValueOnce({ id: 3, sender_id: 2 });
  const other = await request(app).delete('/api/messages/3');
  db.message.findUnique.mockResolvedValueOnce({ id: 4, sender_id: 1, receiver_id: 2, chat_id: 5 });
  const own = await request(app).delete('/api/messages/4');

  expect(other.status).toBe(403);
  expect(own.status).toBe(200);
  expect(db.message.update).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith('message:deleted', expect.objectContaining({ messageId: 4 }));
});
