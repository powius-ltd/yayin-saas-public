"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CHANNELS, PRODUCT_TYPES, type CardField, type ProfileRow } from "@/lib/profile/map";

type Props = { field: CardField; profile: ProfileRow; pending: boolean; onSave: (value: unknown) => void; onCancel: () => void };

const radio = (name: string, value: string, checked: boolean, label: string, onChange: () => void, disabled: boolean) => (
  <label key={value}>
    <input type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={disabled} />
    <span>{label}</span>
  </label>
);

// Kart başına küçük form; sunucu aynı değeri yeniden doğrular (validateField).
export function FieldEditor({ field, profile, pending, onSave, onCancel }: Props) {
  const t = useTranslations("profile");
  const [type, setType] = useState<string>(profile.product_type ?? "");
  const [text, setText] = useState(field === "audience" ? (profile.audience_text ?? "") : (profile.product_text ?? ""));
  const [health, setHealth] = useState(profile.health_segment ?? false);
  const [price, setPrice] = useState<number | null>(profile.price_band);
  const [primary, setPrimary] = useState<string>(profile.channel_primary ?? "");
  const [secondary, setSecondary] = useState<string>(profile.channel_secondary ?? "");
  const [sales, setSales] = useState(profile.goal_sales_month?.toString() ?? "");
  const [band, setBand] = useState<number | null>(profile.goal_follower_band);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (field === "product") onSave({ type, text, health });
    else if (field === "audience") onSave({ text });
    else if (field === "price") onSave({ band: price });
    else if (field === "channel") onSave({ primary, secondary: secondary || null });
    else onSave({ salesMonth: sales === "" ? null : Number(sales), followerBand: band });
  };

  return (
    <form className="form card-edit" onSubmit={submit} data-testid={`edit-${field}`}>
      {field === "product" && (
        <>
          <fieldset className="field"><legend>{t("cards.product")}</legend>
            <div className="chips">{PRODUCT_TYPES.map((p) => radio("ptype", p, type === p, t(`productType.${p}`), () => setType(p), pending))}</div>
          </fieldset>
          <div className="field"><label htmlFor="f-product">{t("productTextLabel")}</label>
            <input id="f-product" type="text" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} disabled={pending} /></div>
          <fieldset className="field"><legend>{t("healthLabel")}</legend>
            <div className="chips">
              {radio("health", "1", health, t("healthYes"), () => setHealth(true), pending)}
              {radio("health", "0", !health, t("healthNo"), () => setHealth(false), pending)}
            </div>
          </fieldset>
        </>
      )}
      {field === "audience" && (
        <div className="field"><label htmlFor="f-audience">{t("audienceLabel")}</label>
          <input id="f-audience" type="text" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} disabled={pending} /></div>
      )}
      {field === "price" && (
        <fieldset className="field"><legend>{t("cards.price")}</legend>
          <div className="chips">{[0, 1, 2, 3, 4].map((b) => radio("price", String(b), price === b, t(`priceBand.${b}`), () => setPrice(b), pending))}</div>
        </fieldset>
      )}
      {field === "channel" && (
        <>
          <fieldset className="field"><legend>{t("channelPrimary")}</legend>
            <div className="chips">{CHANNELS.map((c) => radio("cprimary", c, primary === c, t(`channelNames.${c}`), () => setPrimary(c), pending))}</div>
          </fieldset>
          <fieldset className="field"><legend>{t("channelSecondary")}</legend>
            <div className="chips">
              {radio("csecond", "", secondary === "", t("noSecond"), () => setSecondary(""), pending)}
              {CHANNELS.filter((c) => c !== primary).map((c) => radio("csecond", c, secondary === c, t(`channelNames.${c}`), () => setSecondary(c), pending))}
            </div>
          </fieldset>
        </>
      )}
      {field === "goal" && (
        <>
          <div className="field"><label htmlFor="f-sales">{t("salesLabel")}</label>
            <input id="f-sales" type="text" inputMode="numeric" value={sales} onChange={(e) => setSales(e.target.value.replace(/\D/g, "").slice(0, 6))} disabled={pending} /></div>
          <fieldset className="field"><legend>{t("followerGoalLabel")}</legend>
            <div className="chips">{[0, 1, 2, 3, 4, 5].map((b) => radio("fband", String(b), band === b, t(`followerBand.${b}`), () => setBand(b), pending))}</div>
          </fieldset>
        </>
      )}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={pending} data-testid={`save-${field}`}>{pending ? t("saving") : t("save")}</button>
        <button type="button" className="btn" onClick={onCancel} disabled={pending}>{t("cancel")}</button>
      </div>
    </form>
  );
}
