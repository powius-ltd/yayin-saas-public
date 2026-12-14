import { ZERNIO_BASE, REQUEST_TIMEOUT_MS } from "./zernio";
import { ContentFetchError } from "./types";

// Zernio profili çalışma alanı başına (karar 27 Kas): adı `ws-<workspaceId>`; hesap kaldırılınca Zernio'daki bağlantı da kesilir.
// Gerçek çağrılar (ZernioAdmin "real") bu pakette ÇALIŞTIRILMAZ; yalnız sahte fetch testi var.
// Uç noktalar DOĞRULANMADI (SPEC: profil oluşturma belgesiz): GET/POST /profiles, DELETE /accounts/{id}; canlı denemede doğrulanacak.
export interface ZernioAdmin {
  /** Çalışma alanının profilini bulur ya da oluşturur; profil kimliği döner. */
  ensureProfile(workspaceId: string): Promise<string>;
  /** Zernio'daki hesap bağlantısını keser. Zaten yoksa (404) başarılı sayılır. */
  disconnectAccount(accountId: string): Promise<void>;
}

export const profileName = (workspaceId: string) => `ws-${workspaceId}`;

export function realZernioAdmin(apiKey: string, fetchImpl: typeof fetch = fetch): ZernioAdmin {
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
    let res: Response;
    try {
      res = await fetchImpl(`${ZERNIO_BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new ContentFetchError("failed", "Zernio request failed");
    }
    const json = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    if (res.status === 401 || res.status === 403) throw new ContentFetchError("unauthorized", "Connection needs to be renewed");
    if (res.status === 429) throw new ContentFetchError("rate_limited", "Zernio rate limit reached");
    return { status: res.status, json };
  };
  const idOf = (o: unknown): string | null => {
    const r = o as { _id?: unknown; id?: unknown } | null;
    const v = r?._id ?? r?.id;
    return typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
  };
  return {
    async ensureProfile(workspaceId) {
      const name = profileName(workspaceId);
      const list = await call("GET", "/profiles");
      if (list.status >= 200 && list.status < 300) {
        const found = ((list.json.profiles as { name?: unknown }[] | undefined) ?? []).find((p) => p.name === name);
        const id = idOf(found);
        if (id) return id;
      }
      const made = await call("POST", "/profiles", { name });
      const id = made.status >= 200 && made.status < 300 ? idOf(made.json.profile ?? made.json) : null;
      if (!id) throw new ContentFetchError("failed", "Zernio request failed");
      return id;
    },
    async disconnectAccount(accountId) {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(accountId)) throw new ContentFetchError("failed", "Invalid account id");
      const r = await call("DELETE", `/accounts/${accountId}`);
      if (r.status === 404 || (r.status >= 200 && r.status < 300)) return;
      throw new ContentFetchError("failed", `Zernio request failed (${r.status})`);
    },
  };
}

// Sahte kaynak (ağ yok): aynı çalışma alanı aynı profili alır; kesilen hesaplar kaydedilir.
export function fixtureZernioAdmin(): ZernioAdmin & { profiles: Map<string, string>; disconnected: string[] } {
  const profiles = new Map<string, string>();
  const disconnected: string[] = [];
  return {
    profiles,
    disconnected,
    async ensureProfile(workspaceId) {
      if (!profiles.has(workspaceId)) profiles.set(workspaceId, `prof_${profiles.size + 1}`);
      return profiles.get(workspaceId)!;
    },
    async disconnectAccount(accountId) {
      disconnected.push(accountId);
    },
  };
}

export function zernioAdminFor(source = process.env.CONTENT_SOURCE, apiKey = process.env.ZERNIO_API_KEY): ZernioAdmin {
  if (source === "zernio") {
    if (!apiKey) throw new ContentFetchError("not_configured", "Zernio API key is not configured");
    return realZernioAdmin(apiKey);
  }
  return fixtureZernioAdmin();
}
