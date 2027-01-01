"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ShowcaseImage } from "./showcase-image";
import { CollectionViewToggle, useCollectionView } from "./view-mode-toggle";
import { showcaseCaptionFields } from "@/lib/showcase-presentation";
import { UiText } from "./ui-text";
export function ShowcaseViews({ heading, children, hasCards, sourceSwitch }: { sourceSwitch: ReactNode; heading: ReactNode; children: ReactNode; hasCards: boolean }) {
  const [view] = useCollectionView();
  return <section className={"showcase-grid-wrap showcase-views" + (view === "list" ? " is-list" : "")}><div className="showcase-section-head">{heading}<div className="showcase-display-tools">{sourceSwitch}<CollectionViewToggle /></div></div>
    {view === "list" && hasCards ? <div className="showcase-list-head" aria-hidden="true"><div className="showcase-list-head-fields"><span /><div>{showcaseCaptionFields.map(field => <span key={field.key}><UiText text={field.label} /></span>)}</div></div></div> : null}
    {children}</section>;
}

type WallCard = {
  href: string; player: string; title: string; facts: Record<string, string>;
  studio?: string; original?: string; rotation?: number;
};

function WallImage({ card, index }: { card: WallCard; index: number }) {
  const [failed, setFailed] = useState(false);
  const studio = failed ? undefined : card.studio;
  const src = studio ?? card.original;
  return <ShowcaseImage key={src} src={src} alt={card.title} rotation={studio ? 0 : card.rotation}
    eager={index < 8} priority={index < 4}
    onStatus={studio && card.original ? status => { if (status === "error") setFailed(true); } : undefined} />;
}

export function ShowcaseGrid({ cards }: { cards: WallCard[] }) {
  return <div className="showcase-grid">
    {cards.map((card, index) => <Link key={card.href} href={card.href} prefetch={false} className="showcase-card">
      <div className="showcase-card-stage"><WallImage key={card.studio ?? card.original} card={card} index={index} /></div>
      <div className="showcase-card-body">
        <h3 title={card.player}>{card.player}</h3>
        <p className="showcase-card-title" title={card.title}>{card.title}</p>
        <dl className="showcase-card-facts">
          {showcaseCaptionFields.map(field => {
            const value = card.facts[field.label];
            return <div key={field.key} data-showcase-fact={field.key}>
              <dt><UiText text={field.label} /></dt>
              <dd className={value ? undefined : "is-empty"} title={value}>{value || "–"}</dd>
            </div>;
          })}
        </dl>
      </div>
    </Link>)}
  </div>;
}
