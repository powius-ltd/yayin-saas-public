"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { importSales, type SalesImportReport } from "@/app/sales-actions";
import type { Field } from "@/lib/sales/templates";
import { ColumnMap } from "./ColumnMap";
import { UploadReport } from "./UploadReport";

type Unmapped = { headers: string[]; sample: string[] };

// Dosya seç → sunucu tanır ve yükler. Tanınmazsa sütun eşleme formu; aynı dosya eşlemeyle tekrar gönderilir.
export function SalesUpload() {
  const t = useTranslations("sales");
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [unmapped, setUnmapped] = useState<Unmapped | null>(null);
  const [report, setReport] = useState<SalesImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (f: File, mapping?: Partial<Record<Field, number>>) => {
    setError(null);
    start(async () => {
      const fd = new FormData();
      fd.set("file", f);
      if (mapping) fd.set("mapping", JSON.stringify(mapping));
      try {
        const res = await importSales(fd);
        if (res.ok) {
          setReport(res.report);
          setUnmapped(null);
        } else if (res.error === "unmapped") {
          setUnmapped({ headers: res.headers, sample: res.sample });
          setReport(null);
        } else setError(res.error);
      } catch {
        setError("failed");
      }
      if (input.current) input.current.value = "";
    });
  };

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setUnmapped(null);
    send(f);
  };

  return (
    <section className="sales-upload">
      <h3 className="sub-title">{t("uploadTitle")}</h3>
      <p className="muted">{t("uploadHow")}</p>
      <label className={`btn sales-pick${pending ? " is-busy" : ""}`} aria-disabled={pending}>
        {pending ? t("uploading") : t("choose")}
        <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" disabled={pending} data-testid="sales-file" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {error && (
        <p className="notice is-error" role="alert" data-testid="sales-error">
          {t(`errors.${error}`)}
        </p>
      )}
      {unmapped && file && (
        <ColumnMap headers={unmapped.headers} sample={unmapped.sample} pending={pending} onSubmit={(m) => send(file, m)} onCancel={() => setUnmapped(null)} />
      )}
      {report && <UploadReport report={report} />}
    </section>
  );
}
