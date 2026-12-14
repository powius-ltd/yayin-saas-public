"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { CARD_FIELDS } from "@/lib/profile/map";
import type { ProfileView } from "@/lib/profile/read";
import { CandidatesCard } from "./CandidatesCard";
import { ProfileCard } from "./ProfileCard";
import { QualityBar } from "./QualityBar";
import { UsernameStep } from "./UsernameStep";

// /baslangic gövdesi: profil yoksa adım 0 (@hesap); varsa 6 kart + öneri kalitesi.
export function ProfileFlow({ view }: { view: ProfileView }) {
  const t = useTranslations("profile");
  const { profile, quality } = view;
  return (
    <div className="profile-wrap" data-testid="profile-flow">
      <h1>{t("title")}</h1>
      {!profile ? (
        <UsernameStep />
      ) : (
        <>
          <p className="muted" data-testid="profile-account">@{profile.ig_username}</p>
          {profile.draft_status === "fallback" && <p className="notice" data-testid="fallback-note">{t("fallbackNote")}</p>}
          <div className="pcards">
            {CARD_FIELDS.map((f) => <ProfileCard key={f} field={f} profile={profile} />)}
            <CandidatesCard view={view} />
          </div>
          {quality && <QualityBar quality={quality} />}
          <Link href="/" className="btn" data-testid="profile-back">{t("back")}</Link>
        </>
      )}
    </div>
  );
}
