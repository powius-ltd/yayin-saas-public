import type { ProfileDraft } from "@/lib/ai/types";
import type { FieldState, QualityField } from "@/lib/scoring";

// Kullanıcının onaylayıp değiştirebildiği kart alanları (kalite alanlarından hesap/rakipler hariç).
export const CARD_FIELDS = ["product", "audience", "price", "channel", "goal"] as const;
export type CardField = (typeof CARD_FIELDS)[number];

export const PRODUCT_TYPES = ["one_on_one", "group_program", "course", "community", "consulting"] as const;
export const CHANNELS = ["whatsapp", "email", "site", "dm"] as const;
export const MAX_TEXT = 200;
export const MAX_GOAL_SALES = 100_000; // tahmin: makul üst sınır

export type ProfileRow = {
  workspace_id: string;
  ig_username: string | null;
  follower_band: number | null;
  product_type: string | null;
  product_text: string | null;
  health_segment: boolean | null;
  audience_text: string | null;
  keywords: string[];
  language: string | null;
  price_band: number | null;
  channel_primary: string | null;
  channel_secondary: string | null;
  goal_sales_month: number | null;
  goal_follower_band: number | null;
  field_state: FieldState;
  quality: number;
  draft_status: "none" | "ready" | "fallback";
  version: number;
};

// 0: <1K, 1: <5K, 2: <10K, 3: <50K, 4: <100K, 5: ≥100K (tahmin).
export function followerBandOf(followers: number): number {
  return followers < 1_000 ? 0 : followers < 5_000 ? 1 : followers < 10_000 ? 2 : followers < 50_000 ? 3 : followers < 100_000 ? 4 : 5;
}

// YZ taslağı -> satır alanları + hangi alanın dolduğu (field_state: src ai | empty).
export function draftToRow(d: ProfileDraft | null, now: Date): { patch: Partial<ProfileRow>; fieldState: FieldState } {
  const at = now.toISOString();
  const state = (filled: boolean) => ({ src: filled ? ("ai" as const) : ("empty" as const), at });
  if (!d) {
    return { patch: { keywords: [] }, fieldState: Object.fromEntries(CARD_FIELDS.map((f) => [f, state(false)])) as FieldState };
  }
  return {
    patch: {
      product_type: d.productType, product_text: d.productText, health_segment: d.healthSegment, audience_text: d.audienceText,
      keywords: d.keywords.slice(0, 10), language: d.language, price_band: d.priceBand, channel_primary: d.channelPrimary, channel_secondary: d.channelSecondary,
    },
    fieldState: {
      product: state(d.productType != null || d.productText != null),
      audience: state(d.audienceText != null),
      price: state(d.priceBand != null),
      channel: state(d.channelPrimary != null),
      goal: state(false), // hedefi YZ bilemez
    },
  };
}

// Kart alanının dolu olup olmadığı (onaylanabilir mi).
export function isFilled(f: CardField, r: ProfileRow): boolean {
  switch (f) {
    case "product": return r.product_type != null || !!r.product_text;
    case "audience": return !!r.audience_text;
    case "price": return r.price_band != null;
    case "channel": return r.channel_primary != null;
    case "goal": return r.goal_sales_month != null || r.goal_follower_band != null;
  }
}

export type FieldValidation = { ok: true; patch: Partial<ProfileRow> } | { ok: false; message: string };

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && v.trim().length <= MAX_TEXT ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

// Tek cümle İngilizce hata (ürün dili). Değer biçimi alana göre.
export function validateField(field: CardField, value: unknown): FieldValidation {
  const o = obj(value);
  if (!o) return { ok: false, message: "Value is invalid." };
  switch (field) {
    case "product": {
      if (!(PRODUCT_TYPES as readonly unknown[]).includes(o.type)) return { ok: false, message: "Product type is invalid." };
      const t = o.text == null || o.text === "" ? null : text(o.text);
      if (o.text != null && o.text !== "" && t == null) return { ok: false, message: "Product description must be 1 to 200 characters." };
      if (o.health != null && typeof o.health !== "boolean") return { ok: false, message: "Health segment must be true or false." };
      return { ok: true, patch: { product_type: o.type as string, product_text: t, health_segment: (o.health as boolean | undefined) ?? null } };
    }
    case "audience": {
      const t = text(o.text);
      return t ? { ok: true, patch: { audience_text: t } } : { ok: false, message: "Audience must be 1 to 200 characters." };
    }
    case "price":
      return isInt(o.band, 0, 4) ? { ok: true, patch: { price_band: o.band } } : { ok: false, message: "Price band must be between 0 and 4." };
    case "channel": {
      if (!(CHANNELS as readonly unknown[]).includes(o.primary)) return { ok: false, message: "Primary channel is invalid." };
      if (o.secondary != null && (!(CHANNELS as readonly unknown[]).includes(o.secondary) || o.secondary === o.primary)) {
        return { ok: false, message: "Secondary channel is invalid." };
      }
      return { ok: true, patch: { channel_primary: o.primary as string, channel_secondary: (o.secondary as string | undefined) ?? null } };
    }
    case "goal": {
      const s = o.salesMonth, b = o.followerBand;
      if (s == null && b == null) return { ok: false, message: "Goal needs monthly sales or a follower band." };
      if (s != null && !isInt(s, 0, MAX_GOAL_SALES)) return { ok: false, message: "Monthly sales goal is invalid." };
      if (b != null && !isInt(b, 0, 5)) return { ok: false, message: "Follower band goal must be between 0 and 5." };
      return { ok: true, patch: { goal_sales_month: (s as number | undefined) ?? null, goal_follower_band: (b as number | undefined) ?? null } };
    }
  }
}

export const toQualityField = (f: CardField): QualityField => f;
