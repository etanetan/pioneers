/** Chat messages from other players (the unread badge counts these only — never game-log lines). */
export function chatFromOthers(chat: { seat: number }[], me: number | null): number {
  return chat.filter(c => c.seat !== me).length;
}
/** Unread = chat messages from others that arrived since the feed was last open/seen. */
export function unreadChat(chat: { seat: number }[], me: number | null, seen: number): number {
  return Math.max(0, chatFromOthers(chat, me) - seen);
}
