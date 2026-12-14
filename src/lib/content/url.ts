// Dış kaynaklı bağlantılar (permalink, thumbnail) href/src'ye yalnız https ile girer; javascript:, data:, http: elenir.
export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
