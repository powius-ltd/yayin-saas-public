export type ProductType = "one_on_one" | "group_program" | "course" | "community" | "consulting";
export type Channel = "whatsapp" | "email" | "site" | "dm";

export type DraftInput = {
  bio: string;
  captions: string[]; // ilk ~5 açıklama
  externalUrl: string | null;
  hashtags: string[];
};

// Alan null = YZ bilmiyor (kart boş kalır). confidence 0-1 taslağın genel güveni.
export type ProfileDraft = {
  productType: ProductType | null;
  productText: string | null; // ≤200
  healthSegment: boolean | null;
  audienceText: string | null; // ≤200
  keywords: string[]; // ≤10
  language: "tr" | "en" | null;
  priceBand: number | null; // 0-4
  channelPrimary: Channel | null;
  channelSecondary: Channel | null;
  confidence: number;
};

// not_configured: anahtar/model yok, ağ çağrısı yapılmadı. invalid: yanıt doğrulamadan geçmedi. failed: ağ/HTTP hatası.
export type AiErrorCode = "not_configured" | "invalid" | "failed";
export type AiResult<T> = { ok: true; value: T; usage?: { inputTokens: number; outputTokens: number } } | { ok: false; code: AiErrorCode };

export interface AiSource {
  draftProfile(input: DraftInput): Promise<AiResult<ProfileDraft>>;
  extractKeywords(input: Pick<DraftInput, "bio" | "captions" | "hashtags">): Promise<AiResult<string[]>>;
}

export const MAX_KEYWORDS = 10;
export const MAX_TEXT = 200;
