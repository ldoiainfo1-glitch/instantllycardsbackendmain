const db = {
  chat: { findFirst: jest.fn(), update: jest.fn() },
  chatParticipant: { updateMany: jest.fn() },
  message: { create: jest.fn() },
  user: { findUnique: jest.fn() },
};
jest.mock('../prismaClient', () => ({ __esModule: true, default: db }));
const push = jest.fn();
jest.mock('../utils/push', () => ({ sendExpoPushNotification: (...a: unknown[]) => push(...a) }));

import { finishCall, iceServers, registerCallHandlers, resetCalls, startCall } from '../services/callService';

const events: { room: string; event: string; payload: any }[] = [];
const emitter = (rooms: string[]) => ({
  to: (room: string) => emitter([...rooms, room]),
  emit: (event: string, payload: any) => rooms.forEach((room) => events.push({ room, event, payload })),
});
const io = { to: (room: string) => emitter([room]) } as any;
const socketFor = (userId: number) => {
  const handlers: Record<string, (...a: any[]) => void> = {};
  const socket = { on: (event: string, fn: any) => (handlers[event] = fn), emit: jest.fn() };
  registerCallHandlers(io, socket as any, userId);
  return { handlers, socket };
};
const sent = (room: string) => events.filter((e) => e.room === room).map((e) => e.event);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  events.length = 0;
  db.chat.findFirst.mockResolvedValue({ id: 5 });
  db.user.findUnique.mockResolvedValue({ name: 'Asha', profile_picture: null, push_token: 'ExponentPushToken[x]' });
  db.message.create.mockImplementation(async ({ data }: any) => ({ id: 1, ...data }));
});
afterEach(() => {
  resetCalls();
  jest.useRealTimers();
});

it('rings the other person and connects them when they accept', async () => {
  const result = (await startCall(io, 1, 2, true)) as { callId: string };
  const callee = socketFor(2);
  const ack = jest.fn();
  callee.handlers['call:accept']({ callId: result.callId }, ack);
  callee.handlers['call:signal']({ callId: result.callId, signal: { sdp: 'answer' } });

  expect(sent('user:2')).toContain('call:incoming');
  expect(callee.socket.emit).toHaveBeenCalledWith('call:incoming', expect.objectContaining({ callId: result.callId, video: true }));
  expect(ack).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  expect(sent('user:1')).toEqual(expect.arrayContaining(['call:accepted', 'call:signal']));
});

it('refuses strangers and people already on a call', async () => {
  db.chat.findFirst.mockResolvedValueOnce(null);
  expect(await startCall(io, 1, 3, false)).toEqual({ error: 'not-allowed' });

  await startCall(io, 1, 2, false);
  expect(await startCall(io, 3, 2, false)).toEqual({ error: 'busy' });
});

it('ignores signals from anyone outside the call', async () => {
  const { callId } = (await startCall(io, 1, 2, false)) as { callId: string };
  const stranger = socketFor(9);
  events.length = 0;

  stranger.handlers['call:signal']({ callId, signal: {} });
  stranger.handlers['call:end']({ callId });

  expect(events).toHaveLength(0);
});

it('records an unanswered call as missed and notifies the person', async () => {
  const { callId } = (await startCall(io, 1, 2, false)) as { callId: string };
  push.mockClear();

  await finishCall(io, callId, null);

  expect(db.message.create.mock.calls[0][0].data.metadata.call).toEqual({ video: false, status: 'missed', duration: 0 });
  expect(push).toHaveBeenCalledWith('ExponentPushToken[x]', 'Asha', 'Missed voice call', expect.anything(), 'calls');
});

it('gives relay credentials only when a relay is configured', () => {
  delete process.env.TURN_SECRET;
  expect(JSON.stringify(iceServers(1))).not.toContain('turn:');
  process.env.TURN_HOST = '1.2.3.4';
  process.env.TURN_SECRET = 's';
  expect(JSON.stringify(iceServers(1))).toContain('turn:1.2.3.4:3478?transport=udp');
});
