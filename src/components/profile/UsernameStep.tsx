"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { skipProfileAction, startProfileAction } from "@/app/profile-actions";
import { parseUsername } from "@/lib/competitors/username";

// Adım 0: @hesap. Gönderince "Hesabına bakıyorum…"; bitince sayfa yenilenir ve kartlar açılır.
export function UsernameStep() {
  const t = useTranslations("profile");
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!parseUsername(username).ok) return setError("invalid");
    start(async () => {
      try {
        const res = await startProfileAction(username);
        if (res.ok) router.refresh();
        else setError(res.error);
      } catch {
        setError("failed");
      }
    });
  };
  const skip = () =>
    start(async () => {
      await skipProfileAction();
      router.push("/");
    });

  return (
    <form className="form profile-step" onSubmit={submit} aria-busy={pending} data-testid="profile-username-form">
      <p>{t("intro")}</p>
      <div className="field">
        <label htmlFor="profile-username">{t("usernameLabel")}</label>
        <input
          id="profile-username" name="username" type="text" value={username} onChange={(e) => setUsername(e.target.value)}
          placeholder={t("usernameHint")} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={200}
          disabled={pending} aria-invalid={error === "invalid"} required
        />
      </div>
      {pending && <p className="muted" role="status" data-testid="profile-looking">{t("looking")}</p>}
      {error && <p className="notice is-error" role="alert" data-testid="profile-error">{t(`errors.${error}`)}</p>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={pending || !username.trim()} data-testid="profile-start">{t("start")}</button>
        <button type="button" className="link-btn" onClick={skip} disabled={pending} data-testid="profile-skip">{t("skip")}</button>
      </div>
    </form>
  );
}
