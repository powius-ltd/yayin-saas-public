import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ProfileView } from "@/lib/profile/read";

// Topbar çipi: profil varsa "Öneri kalitesi %72", /baslangic'a gider.
export async function QualityChip({ view }: { view: ProfileView }) {
  const t = await getTranslations("profile");
  if (!view.quality) return null;
  return (
    <Link href="/baslangic" className="quality-chip" data-testid="quality-chip" aria-label={t("chipAria")}>
      {t("qualityValue", { n: view.quality.quality })}
    </Link>
  );
}
