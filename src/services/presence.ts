/** Who currently has the app open. Kept in memory: the API runs as one process. */
const sockets = new Map<number, number>();

export function connected(userId: number) {
  sockets.set(userId, (sockets.get(userId) ?? 0) + 1);
}

/** Returns true when this was the user's last connection. */
export function disconnected(userId: number) {
  const left = (sockets.get(userId) ?? 1) - 1;
  if (left > 0) {
    sockets.set(userId, left);
    return false;
  }
  sockets.delete(userId);
  return true;
}

export const isOnline = (userId: number) => sockets.has(userId);
