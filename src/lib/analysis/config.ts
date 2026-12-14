// Video analizi sabitleri. "tahmin" işaretliler AK'de (canlı deneme) gerçek veriyle düzeltilir.
export const MONTHLY_QUOTA = 40; // tahmin: workspace başı ayda gerçek analiz, iki kaynak ortak
export const AUTO_QUEUE_RATIO = 0.8; // tahmin: ≥%80'de otomatik kuyruk durur
export const SCENE_THRESHOLD = 0.3; // tahmin: ffmpeg scene eşiği (480p Reels)
export const SILENCE_DB = -35; // tahmin: silencedetect eşiği (dB)
export const SILENCE_MIN_S = 0.4; // tahmin: silencedetect en kısa süre
export const SPEED_SLOW_WPM = 130; // tahmin: altı "yavas" (İngilizce ve dili bilinmeyen döküm, kelime/dk)
export const SPEED_FAST_WPM = 170; // tahmin: üstü "hizli"
// Türkçe hız: hece/dk (hece = ünlü sayısı, Türkçede birebir). Türkçe eklemeli: kelime başına ~2,7 hece (İng. ~1,4), aynı hızda
// kelime/dk ~yarıya düşer; 130/170 kel/dk eşiği Türkçeyi hep "yavas" yapıyordu (canlı deneme 1: 82-106 kel/dk, gözle orta).
// Bant: duraklamasız konuşma diller arası ~5-8 hece/sn (Pellegrino vd. 2011, Language 87/3); Reels'te süreye duraklama dahil
// bölündüğü için ~%30-40 düşer → orta bant ≈3-5 hece/sn. tahmin: AK'de elle etiketli 20 videoyla düzeltilir.
export const SPEED_TR_SLOW_HPM = 180; // tahmin: altı "yavas" (3 hece/sn)
export const SPEED_TR_FAST_HPM = 300; // tahmin: üstü "hizli" (5 hece/sn)
export const TR_HECE_PER_KELIME = 2.7; // tahmin: Türkçe döküm yok, yalnız kelime/dk varsa hece/dk ≈ kel/dk × 2,7
// Renk geçişi (siyah-beyaz ↔ renkli) [Y]: ffmpeg signalstats SATAVG (YUV doygunluk ortalaması, 0-~180), 4 kare/sn örnek.
export const SAT_SAMPLE_FPS = 4;
export const SAT_GRAY_MAX = 4; // tahmin: bu ve altı "siyah-beyaz" (sıkıştırma gürültüsü payı)
export const SAT_COLOR_MIN = 8; // tahmin: bu ve üstü "renkli" (canlı deneme 2: soluk dış mekân renkli çekim ~11-12; s/b ~1-2)
export const SAT_MIN_RUN = 2; // tahmin: her iki yanda en az bu kadar ardışık örnek (0,5 sn)
export const SAT_MAX_GAP_S = 2; // tahmin: gri son örnekten renkli ilk örneğe en çok bu kadar (yavaş geçiş dahil)
export const SAT_CUT_GUARD_S = 0.5; // tahmin: sahne kesmesine bu kadar yakın geçiş efekt değil kesmedir (atılır)
// Anatomi zamanı [Y+M]: modelin verdiği sınır en yakın yerel sınıra (sahne kesmesi, döküm segmenti) bu pencerede oturtulur.
export const ANATOMI_SNAP_S = 0.8; // tahmin
export const MAX_ANATOMI = 12;
export const DOKUM_MAX_SEGMENTS = 400; // 180 sn üst sınırda ~2 segment/sn payı
export const DOKUM_SEG_MAX = 300; // segment metni en çok (kr)
export const MAX_DOWNLOAD_BYTES = 60 * 1024 * 1024;
export const MAX_ANALYZED_SECONDS = 180; // üstü kırpılır (kirpildi=true)
export const DOWNLOAD_TIMEOUT_MS = 60_000;
export const HOOK_MAX_SECONDS = 3;
export const MAX_SCENES = 40;
export const TEXT_MAX = 120; // kanca sözü, ekran yazısı, slayt metni
export const SUMMARY_MAX = 100; // sahne/slayt özeti, anatomi bölümünün işi
export const ACI_MAX = 220; // v2 açı: tek cümle
export const KONSEPT_MAX = 220; // v2 konsept
export const CACHE_DAYS = 90;
export const DOKUM_DAYS = 90; // döküm bu günden sonra NULL'lanır; SQL karşılığı 0014 purge_old_dokum(p_gun default 90) (test eşitliği doğrular)
export const GUVEN_PENALTY = 0.1;
export const KEEP_CUT_WINDOW_S = 10; // kesme_10sn: 10 sn başına kesme sayısı penceresi
// A6 (para): tahmini birim maliyetler (SPEC "Birim maliyet"; AK'de gerçek veriyle düzeltilir).
export const APIFY_POST_EST_USD = 0.0027; // ölçüldü 2026-11-30: 3 koşu × 0,0027 $ (apify~instagram-post-scraper, tek gönderi)
export const GEMINI_EST_USD = 0.0043; // tahmin: ~30 sn Reels için Gemini
export const GEMINI_PRICE_PER_MTOK = { input: 0.1, output: 0.4 } as const; // tahmin ($/milyon token; model adı gelince düzelt)
export const PARTIAL_CACHE_DAYS = 7; // tahmin: kısmi sonuç (indirme düştü) bu kadar gün yeniden denenmez (negatif önbellek)
export const JOB_MAX_ATTEMPTS = 3;
export const REQUEST_RATE = { limit: 30, hours: 24 } as const; // tahmin: "Videoyu incele" workspace başına günde
export const AUTO_SWEEP_RATIO = 2; // YAY-11 eşiği: kendi içerik outlier_ratio ≥ 2
// claude-local (YALNIZ geliştirme): Claude Agent SDK, bilgisayardaki Claude Code girişiyle; abonelik girişi müşteri trafiğinde
// kullanılamaz, NODE_ENV=production'da seçilirse video-source başlangıçta hata verir. LLM maliyeti 0 yazılır; yalnız ses dökümü ücretli.
export const SCRIBE_USD_PER_MIN = 0.0067; // tahmin: ElevenLabs Scribe ~0,40 $/saat ses
export const SCRIBE_EST_USD = 0.0034; // tahmin: ~30 sn Reels için Scribe ayırması (gerçeği süreden düzeltilir)
export const CLAUDE_FRAMES = { min: 8, max: 12, hook: 4 } as const; // tahmin: sahne kareleri + ilk 3 sn'den ek kanca karesi
// Kareler istemde görsel blok (tek mesaj, araç yok): hedef 1-2 tur (yanıt + yapılandırılmış çıktı); 4 = pay. Deneme 1: Read ile 13-14 tur.
export const CLAUDE_LOCAL_MAX_TURNS = 4;
export const CLAUDE_LOCAL_TIMEOUT_MS = 300_000; // tahmin
