import { foldTr } from "./text";

// ASCII katlanmış hashtag/anahtar kelimeyi okunur Türkçeye çevirir. Tek yerde sözlük; bilinmeyen olduğu gibi döner.
// Önce tam eşleşme (birleşik hashtag), sonra tek kelime.
const PHRASES: Record<string, string> = {
  saglikliyasam: "sağlıklı yaşam",
  saglikliyemek: "sağlıklı yemek", sagliklibeslenme: "sağlıklı beslenme", dengelibeslenme: "dengeli beslenme",
  kilovermek: "kilo vermek", kilokontrolu: "kilo kontrolü", sporyap: "spor yap", evdespor: "evde spor",
  diyetisyen: "diyetisyen", onlinedanismanlik: "online danışmanlık", onlineegitim: "online eğitim",
  kisiselgelisim: "kişisel gelişim", girisimcilik: "girişimcilik", dijitalpazarlama: "dijital pazarlama",
  sosyalmedya: "sosyal medya", icerikuretimi: "içerik üretimi", mutluyasam: "mutlu yaşam", dogalyasam: "doğal yaşam",
};
const WORDS: Record<string, string> = {
  saglik: "sağlık", saglikli: "sağlıklı", yasam: "yaşam", beslenme: "beslenme", egitim: "eğitim", danismanlik: "danışmanlık",
  danisan: "danışan", gelisim: "gelişim", kisisel: "kişisel", girisim: "girişim", icerik: "içerik", uretim: "üretim",
  guzellik: "güzellik", cilt: "cilt", bakim: "bakım", yoga: "yoga", pilates: "pilates", kocluk: "koçluk", kocu: "koçu",
  kadin: "kadın", cocuk: "çocuk", anne: "anne", gida: "gıda", seramik: "seramik", atolye: "atölye", kurs: "kurs",
  uyelik: "üyelik", topluluk: "topluluk", dusunce: "düşünce", yasamak: "yaşamak", cozum: "çözüm", iletisim: "iletişim",
};

export function displayTr(raw: string): string {
  const key = foldTr(raw).replace(/^#/, "").trim();
  if (!key) return raw;
  if (PHRASES[key]) return PHRASES[key];
  if (WORDS[key]) return WORDS[key];
  // Bileşik hashtag: sözlükteki kelimelerle tam bölünebiliyorsa böl; yoksa olduğu gibi.
  const split = segment(key);
  return split ? split.join(" ") : raw;
}

function segment(s: string): string[] | null {
  const keys = Object.keys(WORDS).sort((a, b) => b.length - a.length);
  const walk = (rest: string): string[] | null => {
    if (!rest) return [];
    for (const k of keys) {
      if (rest.startsWith(k)) {
        const tail = walk(rest.slice(k.length));
        if (tail) return [WORDS[k], ...tail];
      }
    }
    return null;
  };
  const out = walk(s);
  return out && out.length > 1 ? out : null;
}

export function displayList(raws: readonly string[]): string {
  return raws.map(displayTr).join(", ");
}
