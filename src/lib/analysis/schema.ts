// Kategorik sözlük (SPEC "Alan şeması"; v2 alanları: docs/isler/14-icerik-analizi/KART.md). Sözlük dışı değer "diger" olur.
// v1 kartlar (önbellekte, iş izdüşümünde) okunur kalır: v2 alanları tipte isteğe bağlıdır.
export const CARD_VERSION = 2;

export const BICIM = ["reels", "carousel"] as const;
export const DURUM = ["tam", "kismi"] as const;
export const HOOK_TIP = ["soru", "iddia", "rakam", "hikaye", "zit_gorus", "merak", "demo", "vaat", "diger"] as const;
export const ILK_KARE = ["yuz", "yazi", "ekran", "nesne", "mekan"] as const;
export const CEKIM = ["yuz_konusma", "ekran_kaydi", "b_roll", "yazi_uzeri", "urun", "animasyon", "diger"] as const;
export const KAMERA = ["sabit", "el", "zoom", "pan", "diger"] as const;
export const GECIS = ["kesme", "flas", "kaydirma", "zoom_gecis", "yok"] as const;
// renk_gecisi [Y]: siyah-beyaz ↔ renkli geçiş, ffmpeg doygunluk ölçümünden (model yazamaz; validate ekler).
export const EFEKT = ["metin_animasyon", "emoji", "ses_dalgasi", "filtre", "renk_gecisi"] as const;
export const EFEKT_MODEL = ["metin_animasyon", "emoji", "ses_dalgasi", "filtre"] as const;
export const SES_TIPI = ["kadin", "erkek", "birden_cok", "belirsiz", "yok"] as const;
export const HIZ = ["yavas", "orta", "hizli"] as const;
export const MUZIK_TUR = ["pop", "elektronik", "lofi", "dramatik", "akustik", "diger"] as const;
export const SES_EFEKT = ["whoosh", "pop", "kahkaha", "diger"] as const;
export const YAZI_STIL = ["kutulu_kalin", "duz", "el", "neon", "diger"] as const;
export const YAZI_KONUM = ["ust", "orta", "alt"] as const;
export const ALTYAZI = ["yok", "duz", "vurgulu_kelime"] as const;
export const SABLON = ["liste", "hikaye", "egitim_adim", "once_sonra", "pov", "mit_gercek", "soru_cevap", "diger"] as const;
// urun_gosterimi: gizli CTA (ürün görünür, satış sözü yok).
export const CTA_TUR = ["yorum_kelime", "link_bio", "dm", "kaydet", "paylas", "takip", "satin_al", "urun_gosterimi"] as const;
export const CTA_YER = ["ekran", "soz", "ikisi"] as const;
export const SLAYT_TIP = ["kapak", "madde", "gorsel", "cta", "diger"] as const;
// Anatomi bölüm rolleri (v2). Satış payı: SATIS_ROL süresi / video süresi; değer payı: kalan rollerin süresi / video süresi.
export const ANATOMI_ROL = ["kanca", "baglam", "govde", "donus", "kanit", "kapanis", "cta"] as const;
export const SATIS_ROL: readonly (typeof ANATOMI_ROL)[number][] = ["cta"];
export const RISK = ["once_sonra", "danisan_yorumu", "indirim", "tibbi_iddia", "sponsorlu"] as const;

// Betim, puan değil: bu anahtarlar girdide görülürse reddedilir.
export const FORBIDDEN_KEY = /(puan|skor|score|rating|tahmin|predict)/i;

// Tam kelime eşleşmesi (Türkçe harfler dahil): "saç" eşleşir, "saçma" eşleşmez.
const words = (list: string[]) => new RegExp(`(?<!\\p{L})(${list.join("|")})(?!\\p{L})`, "iu");
// "Kahinlik yok": serbest metinde videonun kendisine değer yargısı/tahmin kalıbı. Eşleşen cümle parçası atılır (ihlal).
export const VERDICT_RE = words([
  "viral\\p{L}*",
  "(iyi|güçlü|zayıf|etkili|başarılı|kötü|harika|mükemmel|vurucu)\\s+(bir\\s+)?(kanca|video|içerik|açılış|reels|cta|kapanış)\\p{L}*",
  "(izlenme|etkileşim|ilgi)\\s+(alır|getirir|çeker|toplar)",
  "dikkat\\s+çekici", "akılda\\s+kalıcı", "tutacak\\p{L}*",
]);
// Dış görünüş tarifi yok (yalnız çekim biçimi): saç, sakal, beden, ten, giysi kalıpları. Eşleşen parça atılır (ihlal).
export const APPEARANCE_RE = words([
  "sakal\\p{L}*", "bıyık\\p{L}*", "saç(ı|lı|ları|larını|ını)?", "kıvırcık\\p{L}*", "kel", "kilolu", "şişman", "zayıf\\s+(bir\\s+)?(kişi|adam|kadın|erkek)",
  "(uzun|kısa)\\s+boylu", "esmer", "sarışın", "kumral", "yakışıklı", "güzel\\s+(bir\\s+)?(kadın|kız|adam)", "gözlüklü", "dövmeli", "makyajlı",
  "beard\\p{L}*", "hair\\p{L}*", "curly", "bald",
]);

// Açıklama regex'i: risk etiketine ek kanıt (yalnız açıklama metninden).
export const RISK_REGEX: Record<(typeof RISK)[number], RegExp> = {
  once_sonra: /(önce[\s-]*sonra|before[\s-]*after)/i,
  danisan_yorumu: /(danışan|müşteri)\s+yorum/i,
  indirim: /(%\s?\d+\s*(indirim|off)|indirim|kampanya|discount)/i,
  tibbi_iddia: /(tedavi eder|kesin çözüm|iyileştirir|\bcures?\b)/i,
  sponsorlu: /(#ad\b|#reklam|#sponsor|iş birliği|paid partnership)/i,
};

// Kaynak etiketi: Y yerel ölçüm, A Apify meta, M model gözlemi.
export type Kaynak = "Y" | "A" | "M";
export const KAYNAK_ALANLARI: Record<string, Kaynak> = {
  sure_sn: "Y",
  kirpildi: "Y",
  en_boy: "Y",
  kesme_10sn: "Y",
  "kanca.sure_sn": "Y",
  "kanca.gorunen": "M",
  "kanca.soylenen": "M",
  "kanca.ekran_yazisi": "M",
  "kanca.tip": "M",
  "kanca.ilk_kare": "M",
  "sahneler.zaman": "Y",
  "sahneler.etiket": "M",
  "sahneler.efekt.renk_gecisi": "Y",
  "ses.konusan_var": "M",
  "ses.ses_tipi": "M",
  "ses.kel_dk": "Y",
  "ses.hece_dk": "Y",
  "ses.hiz": "Y",
  "ses.sessizlik_oran": "Y",
  "ses.lufs": "Y",
  "ses.muzik": "M",
  "ses.muzik.trend": "A",
  "ses.muzik.audio_id": "A",
  "ses.efektler": "M",
  yazi: "M",
  yapi: "M",
  cta: "M",
  aciklama_cta: "A",
  "karusel.slayt_sayisi": "A",
  "karusel.slaytlar": "M",
  risk: "M",
  aci: "M",
  konsept: "M",
  "anatomi.bolumler": "M",
  "anatomi.zaman": "Y",
  "anatomi.oran": "Y",
  dokum: "Y",
};
