import { Response } from 'express';
import prisma from '../prismaClient';
import { AuthRequest } from '../middleware/auth';
import { getIO } from '../services/socketService';
import { sendExpoPushNotification } from '../utils/push';
import { MESSAGE_TYPES, cleanMetadata, formatMessage, previewText } from '../utils/chatMessages';
import { isChatFileUrl } from '../utils/chatUpload';
import { recordGroupCardShares } from '../utils/groupCardShares';

const SENDER = { select: { id: true, name: true, phone: true, profile_picture: true } };

/** The quoted message, only if it belongs to the same conversation. */
async function replyQuote(replyToId: unknown, where: { chat_id?: number; group_id?: number }) {
  const id = Number(replyToId);
  if (!Number.isInteger(id) || id <= 0) return undefined;
  const target = await prisma.message.findFirst({ where: { id, ...where, is_deleted: false }, include: { sender: SENDER } });
  if (!target) return undefined;
  return {
    id: target.id,
    senderId: target.sender_id,
    senderName: target.sender?.name ?? 'User',
    preview: previewText(target.message_type, target.content, target.metadata),
  };
}

function contentError(type: string, content: unknown): string | null {
  if (typeof content !== 'string' || !content) return 'content required';
  if (!MESSAGE_TYPES.includes(type)) return 'Unsupported message type';
  if ((type === 'video' || type === 'audio') && !isChatFileUrl(content)) return 'Upload the file first';
  if ((type === 'image' || type === 'file') && !content.startsWith('https://')) return 'Upload the file first';
  if (type === 'text' && content.length > 10000) return 'Message is too long';
  return null;
}

/** POST /api/messages/send */
export async function sendMessage(req: AuthRequest, res: Response) {
  try {
    const userId = req.user!.userId;
    const { receiverId, groupId, content, messageType = 'text', localMessageId, metadata, replyToId } = req.body;

    const invalid = contentError(messageType, content);
    if (invalid) return res.status(400).json({ error: invalid });
    if (!receiverId && !groupId) return res.status(400).json({ error: 'receiverId or groupId required' });

    const storedType = messageType === 'card' ? 'text' : messageType;
    const meta = cleanMetadata(metadata);
    if (messageType === 'card') meta.isCard = true;

    if (groupId) {
      const membership = await prisma.groupMember.findUnique({
        where: { group_id_user_id: { group_id: groupId, user_id: userId } },
      });
      if (!membership) return res.status(403).json({ error: 'Not a member of this group' });

      const replyTo = await replyQuote(replyToId, { group_id: groupId });
      if (replyTo) meta.replyTo = replyTo;

      const message = await prisma.message.create({
        data: {
          sender_id: userId,
          group_id: groupId,
          content,
          message_type: storedType as any,
          local_message_id: localMessageId || null,
          metadata: Object.keys(meta).length ? meta : undefined,
        },
        include: { sender: SENDER },
      });

      await prisma.group.update({
        where: { id: groupId },
        data: { last_message_id: message.id, last_message_time: message.created_at },
      });
      await prisma.groupMember.updateMany({
        where: { group_id: groupId, user_id: { not: userId } },
        data: { unread_count: { increment: 1 } },
      });

      if (meta.isCard) {
        try {
          const reached = await recordGroupCardShares(userId, groupId, content);
          reached.forEach((id) => getIO()?.to(`user:${id}`).emit('card:shared', { sender_id: String(userId) }));
        } catch (err) {
          console.error('[GROUP-CARD] Could not record the share', err);
        }
      }

      try {
        const io = getIO();
        if (io) {
          const members = await prisma.groupMember.findMany({
            where: { group_id: groupId, user_id: { not: userId } },
            include: { user: { select: { id: true, push_token: true } } },
          });
          const group = await prisma.group.findUnique({ where: { id: groupId }, select: { name: true } });
          const isCard = (() => {
            try {
              const p = JSON.parse(content);
              return !!(p?.full_name || p?.company_name);
            } catch {
              return false;
            }
          })();
          const body = isCard ? 'Sent a business card' : previewText(storedType, content, meta);
          for (const m of members) {
            io.to(`user:${m.user_id}`).emit('group:notification', {
              groupId,
              groupName: group?.name ?? 'Group',
              senderId: userId,
              senderName: message.sender?.name ?? 'Someone',
              content: message.content,
              messageType: message.message_type,
              createdAt: message.created_at,
            });
            if (m.user?.push_token) {
              sendExpoPushNotification(m.user.push_token, group?.name ?? 'Group', `${message.sender?.name ?? 'Someone'}: ${body}`, {
                screen: 'GroupChat',
                groupId,
                groupName: group?.name,
              });
            }
          }
        }
      } catch {
        /* notifications are best effort */
      }

      return res.status(201).json(formatMessage(message));
    }

    const recipient = await prisma.user.findUnique({ where: { id: receiverId }, select: { push_token: true } });
    if (!recipient || receiverId === userId) return res.status(400).json({ error: 'Invalid receiver' });

    let chat = await prisma.chat.findFirst({
      where: {
        is_group: false,
        AND: [{ participants: { some: { user_id: userId } } }, { participants: { some: { user_id: receiverId } } }],
      },
    });
    if (!chat) {
      chat = await prisma.chat.create({
        data: { is_group: false, participants: { create: [{ user_id: userId }, { user_id: receiverId }] } },
      });
    }

    const replyTo = await replyQuote(replyToId, { chat_id: chat.id });
    if (replyTo) meta.replyTo = replyTo;

    const message = await prisma.message.create({
      data: {
        sender_id: userId,
        receiver_id: receiverId,
        chat_id: chat.id,
        content,
        message_type: storedType as any,
        local_message_id: localMessageId || null,
        metadata: Object.keys(meta).length ? meta : undefined,
        is_pending_delivery: true,
      },
      include: { sender: SENDER },
    });

    await prisma.chat.update({
      where: { id: chat.id },
      data: { last_message_id: message.id, last_message_time: message.created_at },
    });
    await prisma.chatParticipant.updateMany({
      where: { chat_id: chat.id, user_id: receiverId },
      data: { unread_count: { increment: 1 } },
    });

    const formatted = formatMessage(message);
    getIO()?.to(`user:${receiverId}`).to(`user:${userId}`).emit('message:new', formatted);

    if (recipient.push_token) {
      sendExpoPushNotification(recipient.push_token, message.sender?.name ?? 'New Message', previewText(storedType, content, meta), {
        screen: 'Chat',
        chatId: chat.id,
      });
    }

    res.status(201).json(formatted);
  } catch (err: any) {
    console.error('sendMessage error:', err);
    res.status(500).json({ error: 'Failed to send message' });
  }
}

/** DELETE /api/messages/:messageId — delete for everyone (sender only) */
export async function deleteMessage(req: AuthRequest, res: Response) {
  try {
    const userId = req.user!.userId;
    const messageId = parseInt(req.params.messageId as string);

    const message = await prisma.message.findUnique({ where: { id: messageId } });
    if (!message) return res.status(404).json({ error: 'Message not found' });
    if (message.sender_id !== userId) return res.status(403).json({ error: 'Can only delete own messages' });

    await prisma.message.update({
      where: { id: messageId },
      data: { is_deleted: true, deleted_at: new Date() },
    });

    const rooms = [message.sender_id, message.receiver_id].filter(Boolean).map((id) => `user:${id}`);
    getIO()?.to(rooms).emit('message:deleted', { messageId, chatId: message.chat_id, groupId: message.group_id });

    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete message' });
  }
}
