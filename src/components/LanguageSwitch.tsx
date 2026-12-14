import { getLocale, getTranslations } from "next-intl/server";
import { setLocale } from "@/app/actions";

export async function LanguageSwitch() {
  const current = await getLocale();
  const t = await getTranslations("topbar");
  return (
    <form action={setLocale} className="lang" role="group" aria-label={t("language")}>
      <input type="hidden" name="next" value="/" />
      {(["tr", "en"] as const).map((l) => (
        <button key={l} name="locale" value={l} aria-pressed={current === l}>
          {l.toUpperCase()}
        </button>
      ))}
    </form>
  );
}
