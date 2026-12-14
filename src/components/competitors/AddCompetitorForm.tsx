"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { addCompetitor } from "@/app/competitor-actions";
import { parseUsername } from "@/lib/competitors/username";

const FREQS = ["daily", "weekly", "monthly"] as const;

type Props = { canGoBack: boolean; onBack: () => void; onAdded: (username: string) => void };

export function AddCompetitorForm({ canGoBack, onBack, onAdded }: Props) {
  const t = useTranslations("competitors");
  const [username, setUsername] = useState("");
  const [frequency, setFrequency] = useState<(typeof FREQS)[number]>("weekly");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = parseUsername(username);
    if (!parsed.ok) {
      setError("invalid");
      return;
    }
    start(async () => {
      try {
        const res = await addCompetitor(username, frequency);
        if (res.ok) {
          setUsername("");
          onAdded(parsed.username);
        } else {
          setError(res.error);
        }
      } catch {
        setError("failed");
      }
    });
  };

  return (
    <form className="form" onSubmit={submit} data-testid="competitor-form" aria-busy={pending}>
      {canGoBack && (
        <button type="button" className="link-btn back" onClick={onBack} disabled={pending}>
          ← {t("back")}
        </button>
      )}
      <h3 className="form-title">{t("formTitle")}</h3>
      <div className="field">
        <label htmlFor="competitor-username">{t("username")}</label>
        <input
          id="competitor-username"
          name="username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t("usernameHint")}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          disabled={pending}
          aria-invalid={error === "invalid"}
          required
        />
      </div>
      <fieldset className="field">
        <legend>{t("freqLabel")}</legend>
        <div className="chips">
          {FREQS.map((f) => (
            <label key={f}>
              <input type="radio" name="frequency" value={f} checked={frequency === f} disabled={pending} onChange={() => setFrequency(f)} />
              <span>{t(`freq.${f}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p className="notice is-error" role="alert" data-testid="competitor-error">
          {t(`errors.${error}`)}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={pending || !username.trim()} data-testid="competitor-submit">
          {pending ? t("adding") : t("submit")}
        </button>
      </div>
    </form>
  );
}
