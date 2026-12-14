"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AnalyzeButton } from "@/components/analysis/AnalyzeButton";
import { useAnalysis } from "@/components/analysis/AnalysisContext";
import { safeHttpsUrl } from "@/lib/content/url";
import type { ContentView } from "@/lib/content/view";

// En iyi 5 gönderi (kat sırasıyla). Bağlantılar yalnız https: ile href/src'ye girer (görünümde süzülür, burada yeniden doğrulanır).
export function TopPosts({ posts }: { posts: ContentView["top"] }) {
  const t = useTranslations("content");
  const format = useFormatter();
  const n = (v: number | null) => (v == null ? "–" : format.number(v));
  const ownIds = useAnalysis()?.data.ownIds ?? {};

  return (
    <section>
      <h3 className="sub-title">{t("topTitle")}</h3>
      {posts.length === 0 ? (
        <p className="muted" data-testid="content-no-top">{t("noTop")}</p>
      ) : (
        <ol className="post-list" data-testid="content-top">
          {posts.map((p) => {
            const thumb = safeHttpsUrl(p.thumbnailUrl);
            const link = safeHttpsUrl(p.permalink);
            return (
              <li key={p.externalId} className="post-row top-row">
                {thumb ? (
                  // Dış CDN küçük resmi: next/image alan adı listesi gerektirir; düz img.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="thumb" src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <span className="thumb thumb-empty" aria-hidden="true" />
                )}
                <div className="post-meta">
                  <span className="ratio">{t("times", { ratio: format.number(p.outlierRatio ?? 0, { maximumFractionDigits: 1 }) })}</span>
                  <span className="muted">{p.postedAt ? format.dateTime(new Date(p.postedAt), { dateStyle: "medium" }) : "–"}</span>
                  <span>
                    {t("viewsN", { n: n(p.views) })} · {t("savesN", { n: n(p.saves) })} · {t("sharesN", { n: n(p.shares) })}
                  </span>
                </div>
                {link && (
                  <a className="link-btn" href={link} target="_blank" rel="noopener noreferrer">
                    {t("open")}
                  </a>
                )}
                {ownIds[p.externalId] && (
                  <AnalyzeButton source="own" postId={ownIds[p.externalId]} metrics={{ views: p.views, reach: p.reach, saves: p.saves, shares: p.shares }} />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
