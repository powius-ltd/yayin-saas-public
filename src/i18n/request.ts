import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { messagesFor } from "./messages";

export const locales = ["tr", "en"] as const;
export type Locale = (typeof locales)[number];
export const LOCALE_COOKIE = "NEXT_LOCALE";

function isLocale(v: string | undefined): v is Locale {
  return v === "tr" || v === "en";
}

// URL'de dil öneki yok: önce çerez, sonra Accept-Language (yalnız en), yoksa tr.
export default getRequestConfig(async () => {
  const jar = await cookies();
  const fromCookie = jar.get(LOCALE_COOKIE)?.value;
  let locale: Locale = "tr";
  if (isLocale(fromCookie)) {
    locale = fromCookie;
  } else {
    const accept = (await headers()).get("accept-language") ?? "";
    if (accept.toLowerCase().startsWith("en")) locale = "en";
  }
  return {
    locale,
    timeZone: "Europe/Istanbul", // kullanıcı saat dilimi gelene kadar sabit; sunucu/istemci uyumu
    messages: messagesFor(locale),
  };
});
