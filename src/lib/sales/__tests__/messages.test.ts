import { describe, expect, it } from "vitest";
import { messagesFor } from "@/i18n/messages";

// Sunucunun döndürdüğü her kodun iki dilde metni var.
const ROW = ["invalid_date", "invalid_email", "invalid_amount", "not_paid", "short_row"] as const;
const FILE = ["auth", "no_file", "too_large", "too_many_rows", "empty", "bad_mapping", "failed"] as const;

describe("satış mesajları", () => {
  it("satır ve dosya hata kodları tr/en", () => {
    for (const l of ["tr", "en"] as const) {
      const s = messagesFor(l).sales;
      for (const c of ROW) expect(s.rowErrors[c], `${l} ${c}`).toBeTruthy();
      for (const c of FILE) expect(s.errors[c], `${l} ${c}`).toBeTruthy();
    }
  });
  it("İngilizce hata metinleri tek cümle", () => {
    for (const v of Object.values(messagesFor("en").sales.errors)) expect(v.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length).toBe(1);
  });
});
