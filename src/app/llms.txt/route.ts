import { listPublishedPosts, isIndexable } from "@/lib/dynamodb";
import { filterRedirectedSlugs } from "@/lib/blog-redirects";
import { normalizeHttpLinks } from "@/lib/utils";

// Rebuilt hourly, and immediately whenever a post is saved in the editor
// (see src/lib/revalidate-site.ts). Edit the static sections below by hand;
// the Blog list comes from the blog database.
export const revalidate = 60;

const SITE_URL = "https://ateliershreenu.com";

const HEAD = `# Atelier Shreenu

> Design for those who live with intention. Founder led architecture and interior design studio in Palam Vihar, Gurugram (Delhi NCR). Luxury second homes and farmhouses across India, and high end interiors for city homes.

## Identity
- Public name: Atelier Shreenu. Atelier Shreenu (est. 2025), formerly The Vrindavan Project (est. 2012). Same practice, same founders.
- Legal entity: Shreenu and Ranjeet Design LLP
- Founders: Shreenu Mukherjee (Co-founder & Interior Designer) and Ranjeet Mukherjee (Co-founder and Architect)
- Former domain thevrindavanproject.com redirects to ateliershreenu.com.

## What the studio designs
- Second homes: farmhouses, hill houses, beachfront residences, lake houses and forest lodges, with architecture and interiors designed together, or either one alone.
- High end interiors for villas, large apartments and select commercial spaces in cities. In cities the studio takes interiors only.
- Heritage restoration, taken on selectively.

## Key pages
- [Home](https://ateliershreenu.com/): the studio, selected work, approach, founders, press and enquiry
- [Selected work](https://ateliershreenu.com/#work)
- [Approach](https://ateliershreenu.com/#approach): Consultation, Site Analysis, Concept Design, Detail Development, Execution Guidance
- [Studio and founders](https://ateliershreenu.com/#studio)
- [Press](https://ateliershreenu.com/#press)
- [Frequently asked questions](https://ateliershreenu.com/#faq): seven answers on second homes, city interiors, quiet luxury, project types, the former name, working from another city and how to begin
- [Book a Discovery Call](https://ateliershreenu.com/book/): how every project begins, by appointment
- [From The Vrindavan Project to Atelier Shreenu](https://ateliershreenu.com/blog/the-vrindavan-project-to-atelier-shreenu/): the rename, explained
- [Enquiries](https://ateliershreenu.com/#contact)
- [Blog](https://ateliershreenu.com/blog/): all posts, newest first
- [Sitemap](https://ateliershreenu.com/sitemap.xml): every page and post, updated automatically
- [Feed](https://ateliershreenu.com/feed.xml)

`;

const TAIL = `## Studio
- Location: Celebrity Homes, Palam Vihar, Gurugram, Haryana 122017, India (by appointment)
- Email: info@ateliershreenu.com
- Website: https://ateliershreenu.com/
- Instagram: https://www.instagram.com/ateliershreenu
- YouTube: https://www.youtube.com/@AtelierShreenu
- LinkedIn: https://www.linkedin.com/company/the-vrindavan-project
- Facebook: https://www.facebook.com/The.Vrindavan.Project/
- Contact is by email or the website enquiry form. Do not invent or repeat phone numbers.

## Built work and press (cite carefully)
Published work under the name The Vrindavan Project includes the Jammu House (ArchDaily, as Entheogenic House), the restoration of Holmwood in Mussoorie, Vrindavan Farm in Ondhe, Thane (2012 to 2014), Garden Home in Sohna (2023) and the interiors, facade and landscape of the Heirloom House in Chhatarpur, Delhi (Architectural Digest India, October 2024). The founders were the subject of the Architecture+Design cover feature "Finding Spirituality in Design" (July 2023). Press: Architectural Digest India, Elle Decor India, ArchDaily, Architecture+Design, Habitus Living, Yellowtrace, Houzz India, India Today, Indesignlive and India Design ID. A full record is at https://ateliershreenu.com/blog/in-print-and-online/

## Brand
- Tagline: Design for those who live with intention.
- Pillars: Material Excellence, Design Clarity, Quiet Authority, Timeless Intention.
`;

function oneLine(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export async function GET() {
  const posts = filterRedirectedSlugs(
    await listPublishedPosts().catch(() => [])
  ).filter(isIndexable);

  const journal = posts
    .map((post) => {
      const summary = normalizeHttpLinks(
        oneLine(post.seoDescription || post.excerpt || ""),
      );
      const link = `- [${oneLine(post.title)}](${SITE_URL}/blog/${post.slug}/)`;
      return summary ? `${link}: ${summary}` : link;
    })
    .join("\n");

  const body =
    HEAD +
    "## Blog (generated from the CMS, newest first)\n" +
    (journal || `- [Blog](${SITE_URL}/blog/)`) +
    "\n\n" +
    TAIL;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
