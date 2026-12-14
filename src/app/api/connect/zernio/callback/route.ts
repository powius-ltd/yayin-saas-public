import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { finishZernioConnect, readCallback, STATE_COOKIE } from "@/lib/content/connect";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function sameState(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

// Zernio yetkilendirme dönüşü: oturum + state çerezi doğrulanır, bağlantı yazılır, ilk çekim koşar. Bu pakette çağrılmaz (zernio modu).
export async function GET(request: NextRequest) {
  const done = (flag: "ok" | "error") => {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = flag === "error" ? "?connect=error" : "";
    const res = NextResponse.redirect(url, 303);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/connect" });
    return res;
  };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return done("error");
  const { data: ws } = await supabase.from("workspaces").select("id").limit(1).maybeSingle();
  if (!ws) return done("error");

  const expected = request.cookies.get(STATE_COOKIE)?.value ?? "";
  if (!sameState(request.nextUrl.searchParams.get("state") ?? "", expected)) return done("error");

  const res = await finishZernioConnect(createAdminClient(), ws.id, readCallback(request.nextUrl.searchParams));
  return done(res.ok && (res.fetched?.ok ?? true) ? "ok" : "error");
}
