import enBase from "../../messages/en.json";
import enAnalysis from "../../messages/en/analysis.json";
import enSales from "../../messages/en/sales.json";
import trBase from "../../messages/tr.json";
import trAnalysis from "../../messages/tr/analysis.json";
import trSales from "../../messages/tr/sales.json";

// Mesajlar ad alanı başına dosyalara bölünür (≤ 400 satır): `messages/<dil>.json` taban + `messages/<dil>/<ad>.json`.
// Yeni ad alanı dosyası buraya iki dilde eklenir; anahtar eşitliği `__tests__/messages.test.ts`.
const ALL = {
  tr: { ...trBase, analysis: trAnalysis, sales: trSales },
  en: { ...enBase, analysis: enAnalysis, sales: enSales },
};

export type MessageLocale = keyof typeof ALL;

export function messagesFor(locale: MessageLocale) {
  return ALL[locale];
}
