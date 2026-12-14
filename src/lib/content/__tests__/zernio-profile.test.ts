import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { disconnect } from "../connect";
import { fixtureZernioAdmin, profileName, realZernioAdmin, zernioAdminFor } from "../zernio-profile";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("sahte kaynak", () => {
  it("çalışma alanı başına profil: aynı alan aynı, farklı alan farklı", async () => {
    const z = fixtureZernioAdmin();
    const a = await z.ensureProfile("ws-a");
    expect(await z.ensureProfile("ws-a")).toBe(a);
    expect(await z.ensureProfile("ws-b")).not.toBe(a);
  });
  it("kaynak seçimi: zernio anahtarsız not_configured, diğerleri sahte", () => {
    expect(() => zernioAdminFor("zernio", undefined)).toThrow(/not configured/);
    expect(zernioAdminFor("zernio-fixture")).toBeTruthy();
  });
});

describe("gerçek yönetici (sahte fetch)", () => {
  it("profil varsa yeniden kullanır, yoksa ad ws-<id> ile oluşturur", async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? json({ profile: { _id: "p_new" } }) : json({ profiles: [{ _id: "p_old", name: profileName("w1") }] }),
    );
    const z = realZernioAdmin("k", f as unknown as typeof fetch);
    expect(await z.ensureProfile("w1")).toBe("p_old");
    expect(f).toHaveBeenCalledTimes(1);
    expect(await z.ensureProfile("w2")).toBe("p_new");
    const post = f.mock.calls.at(-1)!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ name: "ws-w2" });
    expect((post[1]!.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });
  it("hesap kesme: DELETE /accounts/{id}; 404 başarılı, 500 hata, kötü kimlik ağa gitmez", async () => {
    const f = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const z = realZernioAdmin("k", f as unknown as typeof fetch);
    await z.disconnectAccount("acc_1");
    expect(f.mock.calls[0][0] as string).toBe("https://zernio.com/api/v1/accounts/acc_1");
    expect(f.mock.calls[0][1]?.method).toBe("DELETE");
    await realZernioAdmin("k", (async () => json({}, 404)) as unknown as typeof fetch).disconnectAccount("a");
    await expect(realZernioAdmin("k", (async () => json({}, 500)) as unknown as typeof fetch).disconnectAccount("a")).rejects.toMatchObject({ code: "failed" });
    await expect(z.disconnectAccount("../x")).rejects.toMatchObject({ code: "failed" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

// Minimal sahte Supabase: connections seç/sil.
function fakeAdmin(accountId: string | null, deleted: string[]) {
  const q = (op: "select" | "delete") => ({
    eq: (_c: string, v: string) => (op === "delete" ? (deleted.push(v), Promise.resolve({ error: null })) : { maybeSingle: async () => ({ data: accountId ? { external_account_id: accountId } : null }) }),
  });
  return { from: () => ({ select: () => q("select"), delete: () => q("delete") }) } as unknown as SupabaseClient;
}

describe("disconnect", () => {
  it("Zernio'daki bağlantı da kesilir, sonra yerel kayıt silinir", async () => {
    const z = fixtureZernioAdmin();
    const deleted: string[] = [];
    expect(await disconnect(fakeAdmin("acc_9", deleted), "w1", z)).toBe(true);
    expect(z.disconnected).toEqual(["acc_9"]);
    expect(deleted).toEqual(["w1"]);
  });
  it("uzak kesme hata verirse yerel kayıt silinmez (yeniden denenebilir)", async () => {
    const deleted: string[] = [];
    const z = { ensureProfile: async () => "p", disconnectAccount: async () => { throw new Error("x"); } };
    expect(await disconnect(fakeAdmin("acc_9", deleted), "w1", z)).toBe(false);
    expect(deleted).toEqual([]);
  });
  it("bağlantı yoksa uzak çağrı yok", async () => {
    const z = fixtureZernioAdmin();
    expect(await disconnect(fakeAdmin(null, []), "w1", z)).toBe(true);
    expect(z.disconnected).toEqual([]);
  });
});
