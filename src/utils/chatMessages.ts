/** Shared rules for chat messages: previews, safe metadata and the response shape. */

export const MESSAGE_TYPES = ['text', 'image', 'video', 'audio', 'file', 'location', 'card'];
export const DELETED_TEXT = 'This message was deleted';

export function previewText(type: string, content: string, metadata?: any): string {
  if (metadata?.call) {
    const kind = metadata.call.video ? 'video call' : 'voice call';
    return metadata.call.status === 'missed' ? `📞 Missed ${kind}` : `📞 ${kind[0].toUpperCase()}${kind.slice(1)}`;
  }
  if (type === 'image') return '📷 Photo';
  if (type === 'video') return '🎥 Video';
  if (type === 'audio') return '🎤 Voice message';
  if (type === 'file') return `📄 ${metadata?.name || 'Document'}`;
  if (type === 'card' || metadata?.isCard) return 'Sent a business card';
  return content.length > 60 ? `${content.slice(0, 60)}...` : content;
}

/** Keeps only the metadata a client may set; call logs and reply quotes are built by the server. */
export function cleanMetadata(input: any): Record<string, any> {
  const out: Record<string, any> = {};
  if (!input || typeof input !== 'object') return out;
  if (typeof input.name === 'string') out.name = input.name.slice(0, 200);
  if (typeof input.mime === 'string') out.mime = input.mime.slice(0, 100);
  if (Number.isFinite(input.size) && input.size >= 0) out.size = input.size;
  if (Number.isFinite(input.duration) && input.duration >= 0) out.duration = input.duration;
  if (input.isCard) out.isCard = true;
  return out;
}

export function formatMessage(msg: any) {
  const deleted = !!msg.is_deleted;
  return {
    id: msg.id,
    senderId: msg.sender_id,
    receiverId: msg.receiver_id,
    chatId: msg.chat_id,
    groupId: msg.group_id,
    content: deleted ? DELETED_TEXT : msg.content,
    messageType: deleted ? 'text' : msg.metadata?.isCard ? 'card' : msg.message_type,
    isDeleted: deleted,
    isRead: msg.is_read,
    readAt: msg.read_at,
    isDelivered: msg.is_delivered,
    deliveredAt: msg.delivered_at,
    localMessageId: msg.local_message_id,
    metadata: deleted ? null : msg.metadata,
    createdAt: msg.created_at,
    sender: msg.sender
      ? { id: msg.sender.id, name: msg.sender.name, phone: msg.sender.phone, avatar: msg.sender.profile_picture }
      : undefined,
  };
}
