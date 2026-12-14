// Kullanıcı girdisinden Instagram kullanıcı adı ayıklar: "@ad", "ad", boşluklu ya da profil URL'si.
export const USERNAME_RE = /^[a-z0-9._]{1,30}$/;
const HOSTS = new Set(["instagram.com", "www.instagram.com", "m.instagram.com"]);
// Profil olmayan yollar (gönderi, keşfet vb.): URL'nin ilk parçası bunlardan biriyse reddedilir.
const RESERVED = new Set(["p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct", "about", "legal"]);

export type ParsedUsername = { ok: true; username: string } | { ok: false };

export function parseUsername(input: unknown): ParsedUsername {
  let s = String(input ?? "").trim();
  if (!s || s.length > 300) return { ok: false };

  if (/^(https?:\/\/)?[^\s/]*instagram\.com\b/i.test(s)) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    } catch {
      return { ok: false };
    }
    if (!HOSTS.has(url.hostname.toLowerCase())) return { ok: false };
    const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
    if (RESERVED.has(first.toLowerCase())) return { ok: false };
    s = first;
  }

  const name = s.replace(/^@+/, "").toLowerCase();
  // Kullanıcı adında boşluk olmaz; içeride boşluk varsa reddet (yalnız baştaki/sondaki kırpılır).
  return USERNAME_RE.test(name) ? { ok: true, username: name } : { ok: false };
}
