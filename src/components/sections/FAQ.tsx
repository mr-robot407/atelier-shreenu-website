"use client";

import { Fragment, useState } from "react";
import { Container } from "@/components/ui/Container";
import { FadeIn } from "@/components/ui/FadeIn";
import { faqs, faqHeading, faqIntro, type Faq, type FaqLink } from "@/content/faqs";

function renderParagraph(text: string, links: FaqLink[] | undefined, keyPrefix: string) {
  if (!links || links.length === 0) return text;

  let remaining = text;
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (remaining.length > 0) {
    let nextIdx = -1;
    let nextLink: FaqLink | null = null;
    for (const link of links) {
      const idx = remaining.indexOf(link.text);
      if (idx >= 0 && (nextIdx === -1 || idx < nextIdx)) {
        nextIdx = idx;
        nextLink = link;
      }
    }
    if (nextIdx === -1 || !nextLink) {
      nodes.push(<Fragment key={`${keyPrefix}-t${i++}`}>{remaining}</Fragment>);
      break;
    }
    if (nextIdx > 0) {
      nodes.push(
        <Fragment key={`${keyPrefix}-t${i++}`}>{remaining.slice(0, nextIdx)}</Fragment>
      );
    }
    nodes.push(
      <a
        key={`${keyPrefix}-a${i++}`}
        href={nextLink.href}
        className="text-burgundy underline underline-offset-2 hover:no-underline"
      >
        {nextLink.text}
      </a>
    );
    remaining = remaining.slice(nextIdx + nextLink.text.length);
  }

  return nodes;
}

function Answer({ item, idPrefix }: { item: Faq; idPrefix: string }) {
  return (
    <>
      <p className="pb-4 font-sans text-[15px] leading-relaxed text-ink/70 md:max-w-[72ch]">
        {renderParagraph(item.lead, item.links, `${idPrefix}-lead`)}
      </p>
      {item.more && (
        <p className="pb-6 font-sans text-[15px] leading-relaxed text-ink/70 md:max-w-[72ch]">
          {renderParagraph(item.more, item.links, `${idPrefix}-more`)}
        </p>
      )}
    </>
  );
}

export function FAQ() {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section id="faq" className="border-t border-ink/10 py-20 md:py-28">
      <Container>
        <FadeIn>
          <h2
            className="font-sans font-medium uppercase tracking-widest text-ink/40"
            style={{ fontSize: "20px" }}
          >
            {faqHeading}
          </h2>
          <p className="mt-4 mb-12 font-sans text-[14px] leading-relaxed text-ink/60 md:max-w-[72ch]">
            {faqIntro}
          </p>

          <div>
            {faqs.map((item, i) => {
              const isOpen = open === i;
              const buttonId = `faq-button-${i}`;
              const panelId = `faq-panel-${i}`;
              return (
                <div key={i} className="border-t border-ink/10 first:border-t-0">
                  <button
                    id={buttonId}
                    type="button"
                    onClick={() => setOpen(isOpen ? null : i)}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    className="group flex w-full items-start justify-between gap-6 py-6 text-left focus:outline-none"
                  >
                    <span className="font-serif text-[18px] md:text-[20px] leading-snug text-ink group-hover:text-burgundy transition-colors duration-200">
                      {item.q}
                    </span>
                    <span
                      className="mt-1 shrink-0 text-ink/40 transition-all duration-300 group-hover:text-burgundy"
                      style={{ fontSize: "20px", lineHeight: 1 }}
                      aria-hidden
                    >
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>

                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    aria-hidden={!isOpen}
                    className={`grid overflow-hidden transition-[grid-template-rows,opacity,visibility] duration-300 ease-out ${
                      isOpen
                        ? "grid-rows-[1fr] opacity-100 visible"
                        : "grid-rows-[0fr] opacity-0 invisible"
                    }`}
                  >
                    <div className="min-h-0">
                      <Answer item={item} idPrefix={`faq-${i}`} />
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="border-t border-ink/10" />
          </div>
        </FadeIn>
      </Container>
    </section>
  );
}
