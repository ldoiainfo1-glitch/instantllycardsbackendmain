import prisma from '../prismaClient';

/** Marks shares that came from a group; the app saves these contacts to the phone book. */
export const GROUP_SHARE_PREFIX = 'Shared in group ';

/**
 * A card posted in a group also counts as sent to each other member, so it shows
 * in their Sent and Received tabs. Returns the members it now reaches.
 */
export async function recordGroupCardShares(senderId: number, groupId: number, content: string): Promise<number[]> {
  let cardId: number;
  try {
    cardId = parseInt(String(JSON.parse(content).id), 10);
  } catch {
    return [];
  }
  if (!cardId) return [];

  const [card, sender, group, members] = await Promise.all([
    prisma.businessCard.findUnique({ where: { id: cardId } }),
    prisma.user.findUnique({ where: { id: senderId } }),
    prisma.group.findUnique({ where: { id: groupId }, select: { name: true } }),
    prisma.groupMember.findMany({
      where: { group_id: groupId, user_id: { not: senderId } },
      include: { user: { select: { id: true, name: true, phone: true } } },
    }),
  ]);
  if (!card || !sender || !group || members.length === 0) return [];

  const recipients = members.map((m) => String(m.user_id));
  const pair = { card_id: card.id, sender_id: String(senderId), recipient_id: { in: recipients } };
  const existing = await prisma.sharedCard.findMany({ where: pair, select: { recipient_id: true } });
  const message = `${GROUP_SHARE_PREFIX}${group.name}`;

  if (existing.length > 0) {
    await prisma.sharedCard.updateMany({ where: pair, data: { message, sent_at: new Date() } });
  }
  const seen = new Set(existing.map((s) => s.recipient_id));
  const fresh = members.filter((m) => !seen.has(String(m.user_id)));
  if (fresh.length > 0) {
    await prisma.sharedCard.createMany({
      data: fresh.map((m) => ({
        card_id: card.id,
        sender_id: String(senderId),
        recipient_id: String(m.user_id),
        message,
        card_title: card.company_name || card.full_name,
        sender_name: sender.name || sender.phone || 'Unknown',
        recipient_name: m.user.name || m.user.phone || 'Unknown',
        card_photo: card.company_photo || card.logo_url,
        sender_profile_picture: sender.profile_picture,
      })),
    });
  }
  return members.map((m) => m.user_id);
}
