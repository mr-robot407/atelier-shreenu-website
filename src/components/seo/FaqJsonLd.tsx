import { faqs, faqPlainText } from "@/content/faqs";
import {
  WEBSITE_NODE,
  ORGANIZATION_NODE,
  RANJEET_NODE,
  SHREENU_NODE,
} from "@/components/seo/OrgJsonLd";

const HOMEPAGE_DESCRIPTION =
  "Atelier Shreenu, formerly The Vrindavan Project, designs luxury second homes and farmhouses in Delhi NCR and the hills, and high end interiors in Gurugram.";

const HOMEPAGE_TITLE =
  "Atelier Shreenu by The Vrindavan Project | Interior Design and Architecture";

export function HomepageJsonLd() {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      WEBSITE_NODE,
      ORGANIZATION_NODE,
      RANJEET_NODE,
      SHREENU_NODE,
      {
        "@type": "WebPage",
        "@id": "https://ateliershreenu.com/#webpage",
        url: "https://ateliershreenu.com/",
        name: HOMEPAGE_TITLE,
        description: HOMEPAGE_DESCRIPTION,
        isPartOf: { "@id": "https://ateliershreenu.com/#website" },
        about: { "@id": "https://ateliershreenu.com/#organization" },
        publisher: { "@id": "https://ateliershreenu.com/#organization" },
        inLanguage: "en-IN",
      },
      {
        "@type": "FAQPage",
        "@id": "https://ateliershreenu.com/#faq",
        isPartOf: { "@id": "https://ateliershreenu.com/#webpage" },
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: faqPlainText(f),
          },
        })),
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  );
}
