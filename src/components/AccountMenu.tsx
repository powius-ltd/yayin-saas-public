"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// Hesap menüsü: çalışma alanı adı + dil + çıkış tek 44 px düğmenin arkasında (ELESTIRI Y2/Y3).
// İçerik sunucu bileşeni olarak gelir; burada yalnız aç/kapa, dışarı tıklama ve Esc.
export function AccountMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="account" ref={ref}>
      <button ref={btn} type="button" className="account-btn" aria-expanded={open} aria-haspopup="true" aria-label={label} data-testid="account-menu" onClick={() => setOpen((v) => !v)}>
        <span aria-hidden="true">⋯</span>
      </button>
      <div className="account-pop" hidden={!open}>{children}</div>
    </div>
  );
}
