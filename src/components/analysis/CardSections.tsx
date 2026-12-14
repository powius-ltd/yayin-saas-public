"use client";

import { useTranslations } from "next-intl";
import type { AnalysisCard } from "@/lib/analysis/types";
import { AnatomyStrip } from "./AnatomyStrip";
import { markOf, Row, Section, useNum } from "./parts";

// Video kartının bölümleri (KART.md v2): yalnız gözlem ve ölçüm; puan, tahmin, değer yargısı metni yok. Döküm burada yok.
export function CardSections({ card }: { card: AnalysisCard }) {
  const t = useTranslations("analysis");
  const { n1, sec, range, pct } = useNum();
  const e = (group: string, v: string | null | undefined) => (v ? t(`enum.${group}.${v}`) : null);
  const yn = (v: boolean | null | undefined) => (v == null ? null : v ? t("yes") : t("no"));
  const k = card.kanca;
  const s = card.ses;
  const reels = card.bicim === "reels";

  return (
    <>
      {(card.aci || card.konsept) && (
        <Section title={t("section.idea")} mark="model" testId="card-idea">
          <dl className="an-dl">
            <Row label={t("f.aci")} value={card.aci} />
            <Row label={t("f.konsept")} value={card.konsept} />
          </dl>
        </Section>
      )}

      <Section title={t("section.hook")} mark={markOf(card, ["kanca.sure_sn", "kanca.soylenen"])} testId="card-hook">
        {k.soylenen && <blockquote className="an-quote" data-testid="hook-said">{k.soylenen}</blockquote>}
        <dl className="an-dl">
          <Row label={t("f.ekranYazisi")} value={k.ekran_yazisi} mark="model" />
          <Row label={t("f.gorunen")} value={k.gorunen} mark="model" />
          <Row label={t("f.tip")} value={e("kanca_tip", k.tip)} mark="model" />
          <Row label={t("f.ilkKare")} value={e("ilk_kare", k.ilk_kare)} mark="model" />
          <Row label={t("f.sure")} value={sec(k.sure_sn)} mark="olcum" />
        </dl>
      </Section>

      {card.anatomi && card.sure_sn ? (
        <Section title={t("section.anatomy")} mark="karma" testId="card-anatomy">
          <AnatomyStrip anatomi={card.anatomi} sure={card.sure_sn} />
        </Section>
      ) : null}

      {card.sahneler.length > 0 && (
        <Section title={t("scenesN", { n: card.sahneler.length })} mark="karma" testId="card-scenes">
          <ol className="an-scenes">
            {card.sahneler.map((sc, i) => (
              <li key={i} data-testid="scene">
                <span className="an-seg-time">{range(sc.bas_sn, sc.bit_sn)}</span>
                <span>
                  {[e("cekim", sc.cekim), e("kamera", sc.kamera), e("gecis", sc.gecis), ...sc.efekt.map((x) => e("efekt", x))].filter(Boolean).join(" · ")}
                </span>
                {sc.ozet && <span className="muted">{sc.ozet}</span>}
              </li>
            ))}
          </ol>
        </Section>
      )}

      {reels && (
        <Section title={t("section.audio")} mark="karma" testId="card-audio">
          <dl className="an-dl">
            <Row label={t("f.konusan")} value={yn(s.konusan_var)} mark="model" />
            <Row label={t("f.sesTipi")} value={e("ses_tipi", s.ses_tipi)} mark="model" />
            <Row
              label={t("f.hiz")}
              value={s.hiz ? `${e("ses_hiz", s.hiz)}${s.hece_dk != null ? ` · ${t("perMinSyl", { n: n1(s.hece_dk) })}` : s.kel_dk != null ? ` · ${t("perMinWord", { n: n1(s.kel_dk) })}` : ""}` : null}
              mark={markOf(card, ["ses.hiz", "ses.kel_dk"])}
            />
            <Row label={t("f.sessizlik")} value={pct(s.sessizlik_oran)} mark="olcum" />
            <Row label={t("f.lufs")} value={s.lufs == null ? null : t("lufsN", { n: n1(s.lufs) })} mark="olcum" />
            <Row
              label={t("f.muzik")}
              value={s.muzik.var == null ? t("unknown") : s.muzik.var ? (e("muzik_tur", s.muzik.tur) ?? t("yes")) + (s.muzik.trend ? ` · ${t("trend")}` : "") : t("no")}
              mark="model"
            />
            <Row label={t("f.efektler")} value={s.efektler.map((x) => e("ses_efekt", x)).join(", ")} mark="model" />
          </dl>
        </Section>
      )}

      <Section title={t("section.text")} mark="model" testId="card-text">
        <dl className="an-dl">
          <Row label={t("f.yaziVar")} value={yn(card.yazi.var)} />
          {card.yazi.var && (
            <>
              <Row label={t("f.stil")} value={e("yazi_stil", card.yazi.stil)} />
              <Row label={t("f.konum")} value={e("yazi_konum", card.yazi.konum)} />
              <Row label={t("f.altyazi")} value={e("altyazi", card.yazi.altyazi)} />
              <Row label={t("f.oran")} value={pct(card.yazi.oran)} />
            </>
          )}
        </dl>
      </Section>

      <Section title={t("section.structure")} mark="model" testId="card-structure">
        <dl className="an-dl">
          <Row label={t("f.sablon")} value={e("yapi_sablon", card.yapi.sablon)} />
          <Row label={t("f.madde")} value={card.yapi.madde_sayisi} />
          <Row label={t("f.dongu")} value={yn(card.yapi.dongu)} />
        </dl>
      </Section>

      <Section title={t("section.cta")} mark={card.cta.length ? "model" : undefined} testId="card-cta">
        {card.cta.length === 0 ? (
          <p className="muted">{t("noCta")}</p>
        ) : (
          <ul className="an-list">
            {card.cta.map((c, i) => (
              <li key={i} data-testid="cta">
                <b>{e("cta_tur", c.tur)}</b>
                {c.sn != null && <span> · {sec(c.sn)}</span>}
                {c.yer && <span className="muted"> · {e("cta_yer", c.yer)}</span>}
              </li>
            ))}
          </ul>
        )}
        {card.aciklama_cta != null && (
          <dl className="an-dl">
            <Row label={t("f.aciklamaCta")} value={yn(card.aciklama_cta)} mark="olcum" />
          </dl>
        )}
      </Section>

      {card.karusel && (
        <Section title={t("slidesN", { n: card.karusel.slayt_sayisi ?? card.karusel.slaytlar.length })} mark="karma" testId="card-slides">
          <ol className="an-scenes">
            {card.karusel.slaytlar.map((sl) => (
              <li key={sl.sira} data-testid="slide">
                <span className="an-seg-time">{t("slideN", { n: sl.sira })}</span>
                <span>{e("slayt_tip", sl.tip)}</span>
                {sl.metin && <span>“{sl.metin}”</span>}
                {sl.ozet && <span className="muted">{sl.ozet}</span>}
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}
