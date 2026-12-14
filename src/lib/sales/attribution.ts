// Satış → kişi (lead) eşleme arayüzü. Kişi tablosu henüz yok (YAY-16 E4 `leads`): bugün tüm satışlar
// "kaynağı bilinmiyor". `leads` gelince tek uygulama yazılır: e-posta (küçük harf) → lead id; eşleşmeyen yok sayılır.
export type ResolveLeads = (workspaceId: string, emailsLower: string[]) => Promise<Map<string, string>>;
