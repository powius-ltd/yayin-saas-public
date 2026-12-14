"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { acceptCandidates, refreshCandidates, rejectCandidate } from "@/app/candidate-actions";
import { MAX_COMPETITORS } from "@/lib/competitors/schedule";
import { reasonLine } from "@/lib/profile/reason-text";
import type { CandidateView, ProfileView } from "@/lib/profile/read";

// Rakipler kartı: en çok 8 aday (grup etiketi, neden satırı), toplam ≤5 seç; ≥%80 kullanımda "başka öneriler" kapalı.
export function CandidatesCard({ view }: { view: ProfileView }) {
  const t = useTranslations("profile");
  const router = useRouter();
  const room = Math.max(0, MAX_COMPETITORS - view.competitorCount);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const budgetOff = view.usageLevel !== "ok";

  const toggle = (u: string) => setPicked((p) => (p.includes(u) ? p.filter((x) => x !== u) : p.length < room ? [...p, u] : p));
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => {
    setError(null);
    start(async () => {
      try {
        const res = await fn();
        if (res.ok) {
          after?.();
          router.refresh();
        } else setError(res.error ?? "failed");
      } catch {
        setError("failed");
      }
    });
  };

  const row = (c: CandidateView) => {
    const on = picked.includes(c.username);
    const why = reasonLine(t, c.reasons);
    return (
      <li key={c.username} className={`cand${on ? " is-selected" : ""}`} data-testid="candidate" data-username={c.username}>
        <label className="cand-pick">
          <input type="checkbox" checked={on} onChange={() => toggle(c.username)} disabled={pending || (!on && picked.length >= room)} />
          <span><b>@{c.username}</b> <span className="tag" data-testid="candidate-group">{t(c.grp)}</span></span>
        </label>
        <p className="muted">{t("why")}: {why}</p>
        <div className="form-actions">
          <a className="link-btn" href={`https://www.instagram.com/${encodeURIComponent(c.username)}/`} target="_blank" rel="noopener noreferrer">{t("openProfile")}</a>
          <button type="button" className="link-btn" onClick={() => run(() => rejectCandidate(c.username), () => setPicked((p) => p.filter((x) => x !== c.username)))} disabled={pending}>{t("reject")}</button>
        </div>
      </li>
    );
  };

  return (
    <section className="pcard" data-testid="card-competitors">
      <header className="pcard-head"><h3>{t("cards.competitors")}</h3><span className="tag">{view.competitorCount}/{MAX_COMPETITORS}</span></header>
      {view.candidates.length === 0 ? (
        <p className="muted" data-testid="no-candidates">{t("noCandidates")}</p>
      ) : (
        <>
          <p className="muted">{t("candidatesIntro", { n: room })}</p>
          <ul className="cand-list">{view.candidates.map(row)}</ul>
        </>
      )}
      {room === 0 && <p className="muted">{t("limitReached")}</p>}
      {budgetOff && <p className="muted" data-testid="budget-note">{t("budgetNote")}</p>}
      {error && <p className="notice is-error" role="alert" data-testid="candidates-error">{t(`errors.${error}`)}</p>}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" disabled={pending || picked.length === 0} data-testid="accept-selected"
          onClick={() => run(() => acceptCandidates(picked), () => setPicked([]))}>
          {pending ? t("adding") : t("addSelected", { n: picked.length })}
        </button>
        <button type="button" className="btn" disabled={pending || budgetOff} data-testid="more-suggestions" onClick={() => run(() => refreshCandidates())}>
          {pending ? t("loading") : t("moreSuggestions")}
        </button>
      </div>
    </section>
  );
}
