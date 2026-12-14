"use client";

import { useFormatter } from "next-intl";

// Para birimi biliniyorsa yerel para biçimi; değilse yalnız sayı (TRY ile USD asla toplanmaz, çağıran ayrı tutar).
export function useMoney() {
  const format = useFormatter();
  return (total: number, currency: string | null) =>
    currency ? format.number(total, { style: "currency", currency, maximumFractionDigits: 2 }) : format.number(total, { maximumFractionDigits: 2 });
}
