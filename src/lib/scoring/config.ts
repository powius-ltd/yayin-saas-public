// Skor sabitleri: yalnız burada. Hepsi tahmin; kaynak 13 SPEC "Formüller" (ALGORITMA-DERIN §3, §4b, §6; ARASTIRMA §3).
// Önseller (μ0, σ0, q̄) kaba; ilk 4 hafta gerçek veriyle ayarlanır (13 SPEC Açık sorular 2).

export const KAPPA = 4; // tahmin: μ_a büzülme ağırlığı
export const NU = 4; // tahmin: σ_a büzülme ağırlığı
export const SIGMA_FLOOR = 0.25; // tahmin: σ_a tabanı
export const MAD_SCALE = 1.4826; // normal dağılımda MAD -> σ

export const MIN_AGE_HOURS = 72; // tahmin: bundan genç gönderi "erken", karar dışı
export const MAX_AGE_DAYS = 90; // tahmin: tabana giren en eski gönderi
export const BASELINE_MAX_POSTS = 30; // tahmin: tabanda en yeni N gönderi

export const COMMENT_CAP_RATIO = 0.3; // tahmin: yorum en çok 0,3·beğeni sayılır
export const COMMENT_WEIGHT = 3; // tahmin

export const MIN_TOTAL_POSTS = 5; // tahmin: altı "veri toplanıyor"
export const FULL_N = 8; // tahmin: n≥8 tam güven
export const MIN_FORMAT_N = 3; // tahmin: n<3 tüm biçimler tabanı
export const KAT_MIN = 2; // tahmin
export const Z_FULL = 3.0; // tahmin
export const Z_LOW = 3.5; // tahmin

export const BAND_KAT = { blue: 2, purple: 5, red: 10 } as const; // tahmin: 2-5 mavi, 5-10 mor, ≥10 kırmızı

// Sıra ağırlıkları ve sınırları
export const RANK_W = { z: 0.55, reach: 0.25, quality: 0.2 } as const; // tahmin
export const RANK_Z_CAP = 6; // tahmin
export const RANK_REACH_CAP = 2; // tahmin
export const QUALITY_SMOOTH = 100; // tahmin: q için Bayes ağırlığı
export const QUALITY_LN_SPAN = Math.log(3); // tahmin

export const Q_BAR = 0.04; // tahmin: beğeni/izlenme havuz ortalaması

// Havuz önselleri: takipçi bandı × biçim. Reels μ0: 1-5K, 5-10K, 10-50K (Socialinsider 2025 Reels ort. izlenme 580 / 1.000 / 2.460).
export const REELS_PRIOR_BANDS = [
  { maxFollowers: 5_000, mu0: -1.6 }, // tahmin
  { maxFollowers: 10_000, mu0: -2.0 }, // tahmin
  { maxFollowers: Infinity, mu0: -2.2 }, // tahmin
] as const;
export const REELS_SIGMA0 = 0.8; // tahmin
export const STATIC_MU0 = Math.log(0.025); // tahmin: karusel/görsel
export const STATIC_SIGMA0 = 0.7; // tahmin

// Gerçeklik (V2). Kaynak 13 SPEC "GERÇEKLİK HESAP"; hepsi tahmin.
export const REAL_PRIOR = { muER: Math.log(0.025), sigmaER: 0.7, muCR: Math.log(0.03), sigmaCR: 0.7 } as const; // tahmin: ER (m/F) ve yorum/beğeni dilimi
export const REAL_W = { s1: 0.25, s2: 0.15, s4: 0.2, s5: 0.1, s6: 0.1 } as const; // tahmin; toplam 0,80 (s3, s7 V1.5)
export const REAL_W_SUM = 0.8;
export const SK_FREE = 1; // tahmin: sk(d) ilk 1 birim cezasız
export const SK_SPAN = 3; // tahmin
export const S2_FREE = 1; // tahmin
export const S2_SPAN = 3; // tahmin
export const JUMP_MAD_K = 5; // tahmin: g_t > med(g) + 5·1,4826·MAD(g)
export const JUMP_MIN_GROWTH = 0.05; // tahmin: ln büyüme tabanı
export const JUSTIFIED_WINDOW_DAYS = 7; // tahmin: haklı sıçrama penceresi
export const JUSTIFIED_KAT = 5; // tahmin
export const S4_PENALTY = 0.35; // tahmin: haksız sıçrama başına
export const S4_PENALTY_CAP = 0.7; // tahmin
export const S4_SHORT_SERIES = 0.7; // tahmin: seri < MIN_SERIES ise
export const MIN_SERIES = 4; // tahmin
export const S5_SIGMA_FULL = 0.15; // tahmin: σ_ham bu değerde s5=1
export const S6_PENALTY = 0.34; // tahmin
export const S6_FOLLOW_RATIO = 1.5; // tahmin
export const S6_SMALL_FOLLOWERS = 5_000; // tahmin
export const S6_MIN_POSTS = 9; // tahmin
export const CAP_UNJUSTIFIED_LOW_ER = 40; // tahmin: haksız sıçrama ∧ z1<-2 → G_a ≤ 40
export const LOW_ER_Z = -2; // tahmin
export const LOW_CONF_N = 8; // tahmin
export const LOW_CONF_FOLLOWERS = 1_000; // tahmin
export const LOW_CONF_HIDDEN_SHARE = 0.3; // tahmin
export const LOW_CONF_PLUSMINUS = 15; // tahmin: arayüzde "62 ±15"
export const BAND_REAL = { good: 70, warn: 45 } as const; // tahmin: ≥70 tutarlı, 45-69 dikkat, <45 inandırıcı değil
export const POST_SUSPICIOUS = 45; // tahmin: G_p< → "etkileşimi şüpheli"
export const POST_HIDDEN = 30; // tahmin: G_p< → varsayılan gizli
export const POST_W = { a1: 0.3, a2: 0.25, a3: 0.25, acc: 0.2 } as const; // tahmin
export const A1_Z_FULL_PENALTY = 6; // tahmin: z≥6 ∧ kalite=0 → a1=0,4
export const A1_PENALTY_VALUE = 0.4; // tahmin
export const Q_Z_SCALE = 0.5; // tahmin: z_q = ln(q/q̄)/0,5
export const A3_SCALE = 0.7; // tahmin
export const FINAL_RANK_FLOOR = 0.5; // tahmin: sıra_son = sıra·(0,5+0,5·G_p/100)

// Aday puanı (V3). Kaynak 13 SPEC "ADAY PUANI".
export const CAND_W = { keywords: 0.35, hashtags: 0.1, size: 0.2, language: 0.1, seeds: 0.15, activity: 0.1 } as const; // tahmin
export const SIZE_SIMILAR_MAX = 5; // tahmin: r ≤ 5 benzer
export const SIZE_SIMILAR_MIN = 0.3; // tahmin
export const SIZE_TARGET_MAX = 30; // tahmin
export const SIZE_DECAY = 2; // tahmin: exp(−d/2)
export const LANG_UNKNOWN = 0.5; // tahmin
export const ACTIVITY_POSTS_FULL = 8; // tahmin: 30 günde 8 gönderi = 1
export const SEED_MULTI = 1; // tahmin
export const SEED_SINGLE = 0.5; // tahmin
export const FILTER_STALE_DAYS = 60; // tahmin
export const FILTER_MIN_FOLLOWERS = 1_000; // tahmin
export const FILTER_MIN_REALNESS = 45; // tahmin
export const PICK_SIMILAR = 5; // tahmin
export const PICK_TARGET = 3; // tahmin
export const STEM_MIN_LEN = 5; // tahmin: ≥5 harfte kök önek
export const STEM_LEN = 5; // tahmin
export const LANG_MIN_CHARS = 40; // tahmin: bundan kısa metin belirsiz

// Öneri kalitesi (V3). ton V1.5'te (w=10), V1'de yok.
export const QUALITY_FIELD_W = { account: 15, product: 15, audience: 10, price: 10, channel: 15, goal: 10, competitors: 15 } as const; // tahmin
export const QUALITY_D = { user: 1, ai: 0.5, empty: 0 } as const; // tahmin
export const QUALITY_COMPETITORS_FULL = 5; // onaylı rakip sayısı = d 1
export const QUALITY_FRESH = [
  { maxDays: 30, f: 1 },
  { maxDays: 90, f: 0.85 },
  { maxDays: Infinity, f: 0.7 },
] as const; // tahmin
export const QUALITY_BAND = { personal: 40, full: 70 } as const; // tahmin: <40 genel, 40-69 kişisel, ≥70 tam

// Havuz önseli (V8): hücre = takipçi bandı (log10, yarım ondalık) × biçim.
export const POOL_MIN_ACCOUNTS = 20; // tahmin: hücrede bu kadar hesap birikince önbellekten
export const POOL_MIN_POSTS = 3; // tahmin: hesabın o biçimde en az gönderisi
export const POOL_BAND_PER_DECADE = 2; // tahmin
