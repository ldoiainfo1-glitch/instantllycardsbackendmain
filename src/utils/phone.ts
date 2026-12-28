export function normalizePhone(raw: string): string {
  const phone = raw.replace(/[\s\-().]/g, '');
  if (phone.startsWith('+91')) return phone.slice(3);
  if (phone.startsWith('+')) return phone.slice(1);
  if (phone.startsWith('91') && phone.length > 10) return phone.slice(2);
  return phone;
}

export function phoneVariants(raw: string): string[] {
  const bare = normalizePhone(raw);
  // The text as typed is included for older accounts saved with spaces.
  return [...new Set([bare, `+91${bare}`, `91${bare}`, raw.trim()])];
}
