// Dış bağlantılar yalnız https: ile href'e girer (javascript:, http:, data: elenir).
export function httpsHref(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    return new URL(u).protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}
