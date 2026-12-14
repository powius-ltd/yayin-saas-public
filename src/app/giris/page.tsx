import { getTranslations } from "next-intl/server";
import { sendMagicLink } from "@/app/actions";

const MESSAGES: Record<string, { key: string; ok: boolean }> = {
  gonderildi: { key: "sent", ok: true },
  gecersiz: { key: "invalidEmail", ok: false },
  hata: { key: "sendFailed", ok: false },
  link: { key: "linkFailed", ok: false },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ durum?: string }> }) {
  const t = await getTranslations("login");
  const { durum } = await searchParams;
  const msg = durum ? MESSAGES[durum] : undefined;

  return (
    <main className="login">
      <h1>{t("title")}</h1>
      <p className="muted">{t("lead")}</p>
      <form action={sendMagicLink} className="login-form">
        <label htmlFor="email">{t("email")}</label>
        <input id="email" name="email" type="email" required autoComplete="email" />
        <button className="btn btn-primary">{t("submit")}</button>
      </form>
      {msg && (
        <p role="status" className={msg.ok ? "notice" : "notice is-error"}>
          {t(msg.key)}
        </p>
      )}
    </main>
  );
}
