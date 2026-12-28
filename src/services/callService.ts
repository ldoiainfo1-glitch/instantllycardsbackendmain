/**
 * One-to-one voice and video calls. The server only introduces the two phones and relays
 * their connection details; audio and video go directly between them (or through TURN).
 * Call state is kept in memory: the API runs as one process.
 */
import crypto from 'crypto';
import type { Server, Socket } from 'socket.io';
import prisma from '../prismaClient';
import { sendExpoPushNotification } from '../utils/push';
import { formatMessage, previewText } from '../utils/chatMessages';

const RING_MS = 45_000;
const DISCONNECT_GRACE_MS = 20_000;

interface Call {
  id: string;
  chatId: number;
  callerId: number;
  calleeId: number;
  video: boolean;
  status: 'ringing' | 'active';
  answeredAt?: number;
  from: { id: number; name: string; avatar: string | null };
  timer?: NodeJS.Timeout;
}

type Ack = (response: Record<string, unknown>) => void;

const calls = new Map<string, Call>();

const busy = (userId: number) => [...calls.values()].some((c) => c.callerId === userId || c.calleeId === userId);
const incoming = (call: Call) => ({ callId: call.id, video: call.video, from: call.from });

export function resetCalls() {
  for (const call of calls.values()) clearTimeout(call.timer);
  calls.clear();
}

async function logCall(io: Server, call: Pick<Call, 'chatId' | 'callerId' | 'calleeId' | 'video'>, status: string, duration: number) {
  const meta = { call: { video: call.video, status, duration } };
  const message = await prisma.message.create({
    data: {
      sender_id: call.callerId,
      receiver_id: call.calleeId,
      chat_id: call.chatId,
      content: previewText('text', '', meta),
      message_type: 'text',
      metadata: meta,
    },
    include: { sender: { select: { id: true, name: true, phone: true, profile_picture: true } } },
  });
  await prisma.chat.update({ where: { id: call.chatId }, data: { last_message_id: message.id, last_message_time: message.created_at } });
  if (status !== 'answered') {
    await prisma.chatParticipant.updateMany({
      where: { chat_id: call.chatId, user_id: call.calleeId },
      data: { unread_count: { increment: 1 } },
    });
  }
  io.to(`user:${call.callerId}`).to(`user:${call.calleeId}`).emit('message:new', formatMessage(message));
}

async function notify(userId: number, title: string, body: string, data: Record<string, unknown>) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { push_token: true } });
  if (user?.push_token) await sendExpoPushNotification(user.push_token, title, body, data, 'calls');
}

export async function finishCall(io: Server, callId: string, byUserId: number | null) {
  const call = calls.get(callId);
  if (!call) return;
  calls.delete(callId);
  clearTimeout(call.timer);

  const answered = call.status === 'active';
  const status = answered ? 'answered' : byUserId === call.calleeId ? 'declined' : 'missed';
  const duration = answered && call.answeredAt ? Math.round((Date.now() - call.answeredAt) / 1000) : 0;
  io.to(`user:${call.callerId}`).to(`user:${call.calleeId}`).emit('call:ended', { callId, reason: status });

  try {
    await logCall(io, call, status, duration);
    if (status === 'missed') {
      await notify(call.calleeId, call.from.name, `Missed ${call.video ? 'video' : 'voice'} call`, { screen: 'Chat', chatId: call.chatId });
    }
  } catch (err) {
    console.error('[Calls] could not record call:', err);
  }
}

export async function startCall(io: Server, callerId: number, toUserId: number, video: boolean) {
  if (!Number.isInteger(toUserId) || toUserId === callerId) return { error: 'not-allowed' };

  // Only people who already have a chat can ring each other.
  const chat = await prisma.chat.findFirst({
    where: {
      is_group: false,
      AND: [{ participants: { some: { user_id: callerId } } }, { participants: { some: { user_id: toUserId } } }],
    },
    select: { id: true },
  });
  if (!chat) return { error: 'not-allowed' };
  if (busy(callerId)) return { error: 'already-in-call' };
  if (busy(toUserId)) {
    await logCall(io, { chatId: chat.id, callerId, calleeId: toUserId, video }, 'missed', 0);
    return { error: 'busy' };
  }

  const caller = await prisma.user.findUnique({ where: { id: callerId }, select: { name: true, phone: true, profile_picture: true } });
  const call: Call = {
    id: crypto.randomUUID(),
    chatId: chat.id,
    callerId,
    calleeId: toUserId,
    video,
    status: 'ringing',
    from: {
      id: callerId,
      name: caller?.name || caller?.phone || 'Someone',
      // Some old profile pictures are huge inline images; they would bloat every call event.
      avatar: caller?.profile_picture?.startsWith('http') ? caller.profile_picture : null,
    },
  };
  call.timer = setTimeout(() => void finishCall(io, call.id, null), RING_MS);
  calls.set(call.id, call);

  io.to(`user:${toUserId}`).emit('call:incoming', incoming(call));
  void notify(toUserId, call.from.name, `Incoming ${video ? 'video' : 'voice'} call. Tap to answer`, {
    screen: 'Call',
    callId: call.id,
  }).catch(() => {});

  return { callId: call.id };
}

export function registerCallHandlers(io: Server, socket: Socket, userId: number) {
  const party = (callId: unknown) => {
    const call = typeof callId === 'string' ? calls.get(callId) : undefined;
    return call && (call.callerId === userId || call.calleeId === userId) ? call : undefined;
  };

  // Ring again if the app was opened (e.g. from the notification) while the call is waiting.
  for (const call of calls.values()) {
    if (call.calleeId === userId && call.status === 'ringing') socket.emit('call:incoming', incoming(call));
  }

  socket.on('call:start', async (data: { toUserId?: number; video?: boolean }, ack?: Ack) => {
    try {
      const result = await startCall(io, userId, Number(data?.toUserId), !!data?.video);
      ack?.(result);
    } catch (err) {
      console.error('[Calls] start failed:', err);
      ack?.({ error: 'failed' });
    }
  });

  socket.on('call:accept', (data: { callId?: string }, ack?: Ack) => {
    const call = party(data?.callId);
    if (!call || call.calleeId !== userId || call.status !== 'ringing') return ack?.({ error: 'ended' });
    call.status = 'active';
    call.answeredAt = Date.now();
    clearTimeout(call.timer);
    io.to(`user:${call.callerId}`).emit('call:accepted', { callId: call.id });
    ack?.({ ok: true, video: call.video, from: call.from });
  });

  socket.on('call:signal', (data: { callId?: string; signal?: unknown }) => {
    const call = party(data?.callId);
    if (!call || !data?.signal) return;
    const other = call.callerId === userId ? call.calleeId : call.callerId;
    io.to(`user:${other}`).emit('call:signal', { callId: call.id, signal: data.signal });
  });

  socket.on('call:end', (data: { callId?: string }) => {
    const call = party(data?.callId);
    if (call) void finishCall(io, call.id, userId);
  });
}

/** Ends calls whose participant went offline and didn't come back. */
export function handleOffline(io: Server, userId: number, isOnline: (id: number) => boolean) {
  setTimeout(() => {
    if (isOnline(userId)) return;
    for (const call of calls.values()) {
      if (call.callerId === userId || (call.calleeId === userId && call.status === 'active')) {
        void finishCall(io, call.id, userId);
      }
    }
  }, DISCONNECT_GRACE_MS).unref?.();
}

/** STUN plus our TURN relay, with credentials that expire after a day. */
export function iceServers(userId: number) {
  const servers: Record<string, unknown>[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  const host = process.env.TURN_HOST;
  const secret = process.env.TURN_SECRET;
  if (host && secret) {
    const username = `${Math.floor(Date.now() / 1000) + 86400}:${userId}`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    servers.unshift({ urls: `stun:${host}:3478` });
    servers.push({ urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`], username, credential });
  }
  return servers;
}
