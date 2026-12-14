"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { confirmFieldAction, updateFieldAction } from "@/app/profile-actions";
import { isFilled, type CardField, type ProfileRow } from "@/lib/profile/map";
import { FieldEditor } from "./FieldEditor";

function valueText(f: CardField, p: ProfileRow, t: ReturnType<typeof useTranslations>): string | null {
  switch (f) {
    case "product": {
      const parts = [p.product_type && t(`productType.${p.product_type}`), p.product_text].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "audience": return p.audience_text;
    case "price": return p.price_band == null ? null : t(`priceBand.${p.price_band}`);
    case "channel": {
      const names = [p.channel_primary, p.channel_secondary].filter(Boolean).map((c) => t(`channelNames.${c}`));
      return names.length ? names.join(" + ") : null;
    }
    case "goal": {
      const parts = [
        p.goal_sales_month != null && t("goalValue", { n: p.goal_sales_month }),
        p.goal_follower_band != null && t("goalBand", { band: t(`followerBand.${p.goal_follower_band}`) }),
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
  }
}

// Tek kart: değer + taslak/onaylı/boş etiketi + ✓ Doğru / ✎ Değiştir.
export function ProfileCard({ field, profile }: { field: CardField; profile: ProfileRow }) {
  const t = useTranslations("profile");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const src = profile.field_state?.[field]?.src ?? "empty";
  const value = valueText(field, profile, t);
  const filled = isFilled(field, profile);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setError(null);
    start(async () => {
      try {
        const res = await fn();
        if (res.ok) {
          setEditing(false);
          router.refresh();
        } else setError(res.error ?? "failed");
      } catch {
        setError("failed");
      }
    });
  };

  return (
    <section className={`pcard is-${src}`} data-testid={`card-${field}`} data-src={src}>
      <header className="pcard-head">
        <h3>{t(`cards.${field}`)}</h3>
        <span className="tag" data-testid={`tag-${field}`}>{t(src === "ai" ? "draftTag" : src === "user" ? "userTag" : "emptyTag")}</span>
      </header>
      {editing ? (
        <FieldEditor field={field} profile={profile} pending={pending} onCancel={() => setEditing(false)} onSave={(v) => run(() => updateFieldAction(field, v))} />
      ) : (
        <>
          <p className={value ? "pcard-value" : "pcard-value muted"} data-testid={`value-${field}`}>{value ?? t("emptyValue")}</p>
          <div className="form-actions">
            {filled && src !== "user" && (
              <button type="button" className="btn" onClick={() => run(() => confirmFieldAction(field))} disabled={pending} data-testid={`confirm-${field}`}>{t("confirm")}</button>
            )}
            <button type="button" className="btn" onClick={() => setEditing(true)} disabled={pending} data-testid={`change-${field}`}>{t("edit")}</button>
          </div>
        </>
      )}
      {error && <p className="notice is-error" role="alert" data-testid={`error-${field}`}>{t(`errors.${error}`)}</p>}
    </section>
  );
}
