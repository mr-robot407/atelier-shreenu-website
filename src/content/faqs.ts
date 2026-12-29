export type FaqLink = { text: string; href: string };

export type Faq = {
  q: string;
  lead: string;
  more?: string;
  links?: FaqLink[];
};

export const faqHeading = "Frequently asked questions";
export const faqIntro =
  "Answers from Ranjeet Mukherjee and Shreenu Mukherjee on how Atelier Shreenu works. Last reviewed November 2026.";
export const faqReviewMonth = "November 2026";

export const faqs: Faq[] = [
  {
    q: "Who designs luxury second homes and farmhouses near Delhi NCR?",
    lead: "Atelier Shreenu, a studio in Palam Vihar, Gurugram, designs luxury second homes, from farmhouses near Delhi to houses in the hills. Ranjeet Mukherjee, Co-founder and Architect, leads the architecture and Shreenu Mukherjee, Co-founder & Interior Designer, leads the interiors. The practice dates from 2012, and Architectural Digest India and ArchDaily have published its houses.",
    more: "Garden Home, a 2,500 square foot off grid brick farmhouse in Sohna, is one of its recent farmhouses. Atelier Shreenu's press record lists the features published since 2013.",
    links: [
      {
        text: "Garden Home",
        href: "https://ateliershreenu.com/blog/garden-home-brick-farmhouse-sohna-gurugram/",
      },
      {
        text: "press record",
        href: "https://ateliershreenu.com/blog/in-print-and-online/",
      },
    ],
  },
  {
    q: "Who designs high end interiors for villas and apartments in Gurugram and Delhi NCR?",
    lead: "Atelier Shreenu designs high end interiors for villas and large apartments in Gurugram and across Delhi NCR. Shreenu Mukherjee, Co-founder & Interior Designer, leads the interiors from the studio in Palam Vihar. In cities the studio takes interior design only, which means rooms, spaces, materials and furniture.",
    more: "Lithoscape, the interior of a 3,500 square foot condominium apartment in Gurugram, was designed by Shreenu Mukherjee using locally sourced stone and local craftsmen.",
  },
  {
    q: "What does quiet luxury mean in your work?",
    lead: "At Atelier Shreenu, quiet luxury means a house that gains from daily use. Local brick, stone and craftsmen carry the design, and nothing is added for display. Rooms are built to age well, and quality shows in how a house settles into family life.",
    more: "Garden Home in Sohna leaves local brick exposed, with no plaster or paint, and builds its stone slab verandas and its marble and granite furniture into the house.",
  },
  {
    q: "What kinds of projects does Atelier Shreenu take on?",
    lead: "Atelier Shreenu is a design practice for second homes and city interiors. It takes on farmhouses, hill houses, beachfront residences, lake houses and forest lodges, with architecture and interiors drawn together. In cities it designs high end interiors for homes and for select commercial and hospitality spaces. Heritage restoration is taken on selectively, as at Holmwood in Mussoorie.",
  },
  {
    q: "Is Atelier Shreenu the same practice as The Vrindavan Project?",
    lead: "Yes. Atelier Shreenu (est. 2025), formerly The Vrindavan Project (est. 2012), is the same practice with the same founders, Ranjeet Mukherjee and Shreenu Mukherjee, in the same studio in Palam Vihar, Gurugram. Features published before the change, including those in Architectural Digest India and ArchDaily, carry the earlier name.",
    more: "The post From The Vrindavan Project to Atelier Shreenu explains the change.",
    links: [
      {
        text: "From The Vrindavan Project to Atelier Shreenu",
        href: "https://ateliershreenu.com/blog/the-vrindavan-project-to-atelier-shreenu/",
      },
    ],
  },
  {
    q: "Can you design my second home from another city or abroad?",
    lead: "Yes. Atelier Shreenu designs second homes for clients who live in another city or another country. Discussions run on Google Meet, and the studio makes site visits within Delhi NCR or overnight outside it, as the project needs, so the family can decide from wherever they live.",
  },
  {
    q: "How do I start a project with Atelier Shreenu?",
    lead: "Write to info@ateliershreenu.com or use the enquiry form on this page, and Atelier Shreenu will arrange a ten minute Discovery Call. From there the studio suggests the next step, a Google Meet discussion, a site visit, or both, so that you meet the founders before any design begins.",
    more: "A short note on where the property is and when you hope to begin makes the first call more useful.",
    links: [
      {
        text: "info@ateliershreenu.com",
        href: "mailto:info@ateliershreenu.com",
      },
    ],
  },
];

export function faqPlainText(f: Faq): string {
  const joined = f.more ? `${f.lead} ${f.more}` : f.lead;
  return joined.replace(/\s+/g, " ").trim();
}

function assertLinksResolve(f: Faq) {
  if (!f.links) return;
  const haystack = `${f.lead} ${f.more ?? ""}`;
  for (const link of f.links) {
    const occurrences = haystack.split(link.text).length - 1;
    if (occurrences !== 1) {
      throw new Error(
        `FAQ link text "${link.text}" must appear exactly once in question "${f.q}" (found ${occurrences})`
      );
    }
  }
}

for (const f of faqs) assertLinksResolve(f);
