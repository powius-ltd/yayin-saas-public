"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

// B3'te gerçek bağlantı akışına bağlanır; şimdilik "yakında".
export function ConnectButton() {
  const t = useTranslations("map");
  const [clicked, setClicked] = useState(false);
  return (
    <button type="button" className="btn connect" onClick={() => setClicked(true)} aria-live="polite">
      {clicked ? t("soon") : t("connect")}
    </button>
  );
}
