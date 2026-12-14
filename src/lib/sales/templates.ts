import { normHeader } from "./parse-values";

// Hazır CSV şablonları: başlık satırından tanınır (normHeader: küçük harf, aksansız, yalnız harf-rakam).
// Stripe: Dashboard > Payments > Export (unified_payments.csv) sütunları, docs.stripe.com (doğrulandı).
// DOĞRULANMADI (gerçek dışa aktarım görülmedi, takma adlarla geniş tutuldu): Shopier sipariş dışa aktarımı,
// Skool üye dışa aktarımı (Price / Tier / JoinedDate). Gerçek dosya gelince yalnız bu dosya düzeltilir.

export type Field = "date" | "email" | "amount" | "currency" | "product" | "utmSource" | "utmCampaign" | "rowId" | "status";
export type Mapping = Partial<Record<Field, number>> & { date: number; email: number; amount: number };
export type TemplateId = "stripe" | "shopier" | "skool" | "manual";
export const REQUIRED: Field[] = ["date", "email", "amount"];
export const OPTIONAL: Field[] = ["currency", "product", "utmSource", "utmCampaign"];

type Template = {
  id: Exclude<TemplateId, "manual">;
  signature: string[]; // hepsi başlıkta olmalı (normHeader)
  aliases: Partial<Record<Field, string[]>>;
  defaultCurrency: string | null;
  dayFirst: boolean;
  okStatus?: string[]; // status sütunu varsa yalnız bunlar sayılır
};

const UTM = { utmSource: ["utmsource", "utmsourcemetadata"], utmCampaign: ["utmcampaign", "utmcampaignmetadata"] };

export const TEMPLATES: Template[] = [
  {
    id: "stripe",
    signature: ["createddateutc", "customeremail", "amount"],
    aliases: { date: ["createddateutc"], email: ["customeremail"], amount: ["amount"], currency: ["currency"], product: ["description"], rowId: ["id"], status: ["status"], ...UTM },
    defaultCurrency: null,
    dayFirst: false,
    okStatus: ["paid", "succeeded", "partiallyrefunded"],
  },
  {
    id: "shopier",
    signature: ["siparisno"],
    aliases: {
      date: ["siparistarihi", "tarih", "odemetarihi"], email: ["aliciepostasi", "alicieposta", "musterieposta", "eposta", "email", "aliciemail"],
      amount: ["toplamtutar", "odenentutar", "siparistutari", "tutar", "fiyat"], currency: ["parabirimi"], product: ["urunadi", "urun"], rowId: ["siparisno"], ...UTM,
    },
    defaultCurrency: "TRY",
    dayFirst: true,
  },
  {
    id: "skool",
    signature: ["email", "price"],
    aliases: { date: ["joineddate", "approvedat", "joined"], email: ["email"], amount: ["price"], currency: ["currency"], product: ["tier", "plan", "membership"], ...UTM },
    defaultCurrency: "USD",
    dayFirst: false,
  },
];

export function templateById(id: TemplateId): Template | null {
  return TEMPLATES.find((t) => t.id === id) ?? null;
}

export function detectTemplate(headers: string[]): { template: Template; mapping: Mapping } | null {
  const norm = headers.map(normHeader);
  for (const t of TEMPLATES) {
    if (!t.signature.every((s) => norm.includes(s))) continue;
    const m: Partial<Record<Field, number>> = {};
    for (const [field, names] of Object.entries(t.aliases) as [Field, string[]][]) {
      const i = names.map((n) => norm.indexOf(n)).find((i) => i >= 0);
      if (i != null) m[field] = i;
    }
    if (REQUIRED.every((f) => m[f] != null)) return { template: t, mapping: m as Mapping };
  }
  return null;
}

// Koçun seçtiği eşleme: zorunlu üç alan var, indeksler başlık içinde ve tekrarsız.
export function validMapping(m: Partial<Record<Field, number>>, columns: number): m is Mapping {
  const used = Object.values(m).filter((v): v is number => v != null);
  if (!REQUIRED.every((f) => m[f] != null)) return false;
  if (used.some((v) => !Number.isInteger(v) || v < 0 || v >= columns)) return false;
  return new Set(used).size === used.length;
}
