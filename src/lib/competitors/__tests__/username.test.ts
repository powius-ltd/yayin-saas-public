import { describe, expect, it } from "vitest";
import { parseUsername } from "../username";

const ok = (s: unknown) => {
  const r = parseUsername(s);
  return r.ok ? r.username : null;
};

describe("kullanıcı adı ayıklama", () => {
  it("düz ad, @ ve büyük harf", () => {
    expect(ok("atolyenova")).toBe("atolyenova");
    expect(ok("@AtolyeNova")).toBe("atolyenova");
    expect(ok("  @atolye.nova_1  ")).toBe("atolye.nova_1");
    expect(ok("\n@a\t")).toBe("a");
  });
  it("profil URL'lerinden ayıklar", () => {
    expect(ok("https://www.instagram.com/atolyenova/")).toBe("atolyenova");
    expect(ok("http://instagram.com/Atolyenova?hl=tr")).toBe("atolyenova");
    expect(ok("instagram.com/atolyenova")).toBe("atolyenova");
    expect(ok("www.instagram.com/atolye.nova/#x")).toBe("atolye.nova");
    expect(ok("https://m.instagram.com/atolyenova/reels/")).toBe("atolyenova");
  });
  it("gönderi/keşfet linkleri ve başka siteler reddedilir", () => {
    expect(ok("https://www.instagram.com/p/Cabc123/")).toBeNull();
    expect(ok("https://www.instagram.com/reel/Cabc123/")).toBeNull();
    expect(ok("https://www.instagram.com/")).toBeNull();
    expect(ok("https://evil.example/instagram.com/atolyenova")).toBeNull();
    expect(ok("https://notinstagram.com/atolyenova")).toBeNull();
  });
  it("geçersiz girdiler", () => {
    for (const bad of ["", "   ", "@", "iki kelime", "ad!", "türkçe", "a".repeat(31), "@@@", null, undefined, "a/b", "x".repeat(400)])
      expect(ok(bad)).toBeNull();
    expect(ok("a".repeat(30))).toBe("a".repeat(30));
  });
});
