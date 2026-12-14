"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { OPTIONAL, REQUIRED, type Field } from "@/lib/sales/templates";

type Props = { headers: string[]; sample: string[]; pending: boolean; onSubmit: (m: Partial<Record<Field, number>>) => void; onCancel: () => void };

// Tanınmayan CSV: her alan için sütun seçimi (zorunlu: tarih, e-posta, tutar). Doğrulama sunucuda da yapılır.
export function ColumnMap({ headers, sample, pending, onSubmit, onCancel }: Props) {
  const t = useTranslations("sales");
  const [m, setM] = useState<Partial<Record<Field, number>>>({});
  const ready = REQUIRED.every((f) => m[f] != null);

  return (
    <form
      className="form sales-map"
      data-testid="sales-map"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSubmit(m);
      }}
    >
      <div>
        <h4 className="form-title">{t("mapTitle")}</h4>
        <p className="muted">{t("mapHow")}</p>
      </div>
      {[...REQUIRED, ...OPTIONAL].map((f) => (
        <div className="field" key={f}>
          <label htmlFor={`sales-map-${f}`}>
            {t(`fields.${f}`)}
            {REQUIRED.includes(f) && <span className="muted"> · {t("required")}</span>}
          </label>
          <select
            id={`sales-map-${f}`}
            className="sales-select"
            data-testid={`sales-map-${f}`}
            value={m[f] ?? ""}
            onChange={(e) => setM((p) => ({ ...p, [f]: e.target.value === "" ? undefined : Number(e.target.value) }))}
          >
            <option value="">{t("none")}</option>
            {headers.map((h, i) => (
              <option key={i} value={i}>
                {h || `#${i + 1}`}
                {sample[i] ? ` (${t("sample", { v: sample[i] })})` : ""}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={!ready || pending} data-testid="sales-map-submit">
          {pending ? t("uploading") : t("mapSubmit")}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
