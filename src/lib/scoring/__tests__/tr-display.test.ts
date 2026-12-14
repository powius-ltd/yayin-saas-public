import { describe, expect, it } from "vitest";
import { displayList, displayTr } from "../tr-display";

describe("displayTr", () => {
  it("bilinen birleşik hashtag", () => expect(displayTr("saglikliyasam")).toBe("sağlıklı yaşam"));
  it("# ve büyük harf", () => expect(displayTr("#SağlıklıYaşam")).toBe("sağlıklı yaşam"));
  it("kelimelere bölünür", () => expect(displayTr("yasamsaglik")).toBe("yaşam sağlık"));
  it("tek kelime", () => expect(displayTr("beslenme")).toBe("beslenme"));
  it("bilinmeyen olduğu gibi", () => {
    expect(displayTr("xyzabc")).toBe("xyzabc");
    expect(displayTr("")).toBe("");
  });
  it("liste", () => expect(displayList(["saglikliyasam", "xyz"])).toBe("sağlıklı yaşam, xyz"));
});

import { fixtureDraft } from "../../ai/fixture";
describe("fixture audienceText", () => {
  it("hashtag'ten okunur Türkçe", () => {
    const d = fixtureDraft({ bio: "", captions: [], hashtags: ["saglikliyasam", "saglikliyasam"], externalUrl: null });
    expect(d.audienceText).toBe("sağlıklı yaşam ile ilgilenenler");
  });
});
