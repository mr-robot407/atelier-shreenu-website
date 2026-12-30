import { listPublishedPosts, type Post } from "@/lib/dynamodb";
import { filterRedirectedSlugs } from "@/lib/blog-redirects";
import { CATEGORIES } from "@/lib/categories";
import { PostGrid } from "@/components/blog/PostGrid";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

// The chip row on /blog/ exposes Design, Lifestyle and Insights. Anything
// else — including the retired "farmhouses" value — is treated as a bad
// filter and redirected to /blog/. Without this redirect, visiting
// /blog/?category=farmhouses printed "No posts in all yet." because
// categoryLabel fell back to "All" while the filter removed every post.
const VALID_CATEGORY_VALUES = new Set(
  CATEGORIES.map((c) => c.value).filter(Boolean),
);

export const revalidate = 60;

const CATEGORY_META: Record<string, { title: string; description: string; intro: string }> = {
  design: {
    title: "Design — The Blog",
    description:
      "Explore design thinking from Atelier Shreenu — spatial decisions, material choices, and the reasoning behind every room we shape.",
    intro:
      "Design, at its most considered, is a conversation between a space and the people who inhabit it. In this category we unpack the decisions that shape Atelier Shreenu projects: why a wall opens instead of closing, why a palette leans warm rather than cool, how natural light is coaxed rather than forced. Each post traces the logic behind a material choice, a layout shift, or a detail that took weeks to resolve. Whether you are a future client looking to understand our process, a design student curious about practice-level decision-making, or simply someone who appreciates spaces built with intention — these essays are written for you.",
  },
  insights: {
    title: "Insights — The Blog",
    description:
      "Industry observations, research, and professional perspectives from the principals of Atelier Shreenu on architecture and interior design in India.",
    intro:
      "Architecture does not exist in isolation — it reflects the culture, economy, and aspirations of its moment. The Insights category is where Atelier Shreenu steps back from individual projects to examine larger forces shaping the built environment in India: how clients are thinking about design, what sustainable practice actually looks like beyond greenwashing, where traditional craft and contemporary detailing can coexist, and what over a decade of running a design studio has taught us about the gap between vision and execution. These are longer, more reflective pieces — the kind of writing that does not date quickly because it is rooted in principle rather than trend.",
  },
  lifestyle: {
    title: "Lifestyle — The Blog",
    description:
      "How Atelier Shreenu thinks about living well — travel references, objects of note, and the sensory details that inform our design practice.",
    intro:
      "Every design practice is shaped by what its principals pay attention to outside the studio. The Lifestyle category is an honest account of the references, experiences, and objects that feed the way Atelier Shreenu sees. A restaurant in Mumbai where the acoustics are as considered as the menu. A heritage haveli that proves restraint is not the same as emptiness. A particular quality of afternoon light in a hill-station room that reappears, years later, in how we position a window. These posts are not aspirational lifestyle content — they are the raw material of a design sensibility, shared in the hope that they resonate with clients who choose Atelier Shreenu because they care about the same things we do.",
  },
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: { category?: string; page?: string };
}): Promise<Metadata> {
  const cat = searchParams.category ?? "";
  const pageNum = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);
  const blogUrl = "https://ateliershreenu.com/blog/";
  const canonical = pageNum > 1 ? `/blog/?page=${pageNum}` : "/blog/";
  if (cat && CATEGORY_META[cat]) {
    const meta = CATEGORY_META[cat];
    return {
      title: meta.title,
      description: meta.description,
      alternates: { canonical: "/blog/" },
      robots: { index: false, follow: true },
      openGraph: {
        type: "website",
        url: blogUrl,
        title: meta.title,
        description: meta.description,
        images: [
          {
            url: "/og-image.jpg",
            width: 1200,
            height: 630,
            alt: "Atelier Shreenu, architecture and interior design studio, Gurugram.",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: meta.title,
        description: meta.description,
        images: ["/og-image.jpg"],
      },
    };
  }
  const baseTitle =
    "The Atelier Shreenu Blog: Notes on Second Homes and Interiors";
  // Paginated pages carry their own title so duplicate-title audits don't
  // flag them against page 1. Short suffix; keeps the full title under
  // the 65-char target when the pageNum is single-digit.
  const title =
    pageNum > 1 ? `The Atelier Shreenu Blog, Page ${pageNum}` : baseTitle;
  const description =
    "Notes from Atelier Shreenu on designing second homes, farmhouses and high end interiors in Delhi NCR and the hills, with built work and press.";
  return {
    title: {
      absolute: title,
    },
    description,
    alternates: {
      canonical,
      types: {
        "application/atom+xml": [
          { url: "/feed.xml", title: "The Atelier Shreenu Blog" },
        ],
      },
    },
    openGraph: {
      type: "website",
      url: blogUrl,
      title,
      description,
      images: [
        {
          url: "/og-image.jpg",
          width: 1200,
          height: 630,
          alt: "Atelier Shreenu, architecture and interior design studio, Gurugram.",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.jpg"],
    },
  };
}

export default async function BlogPage({
  searchParams,
}: {
  searchParams: { category?: string; page?: string };
}) {
  const requestedCategory = (searchParams.category ?? "").trim();
  if (requestedCategory && !VALID_CATEGORY_VALUES.has(requestedCategory)) {
    redirect("/blog/");
  }

  let allPosts: Post[] = [];
  try {
    allPosts = filterRedirectedSlugs(await listPublishedPosts());
  } catch (err) {
    console.error("DynamoDB error:", err);
  }
  const activeCategory = searchParams.category ?? "";
  const page = Math.max(1, parseInt(searchParams.page ?? "1", 10) || 1);

  const posts = activeCategory
    ? allPosts.filter((p) => p.tags?.[0] === activeCategory)
    : allPosts;

  const categoryLabel =
    CATEGORIES.find((c) => c.value === activeCategory)?.label ?? "All";

  const categoryMeta = activeCategory ? CATEGORY_META[activeCategory] : null;

  const blogGraph = activeCategory
    ? null
    : {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "Blog",
            "@id": "https://ateliershreenu.com/blog/#blog",
            url: "https://ateliershreenu.com/blog/",
            name: "The Atelier Shreenu Blog",
            description:
              "Notes from Atelier Shreenu on designing second homes, farmhouses and high end interiors in Delhi NCR and the hills, with built work and press.",
            inLanguage: "en-IN",
            publisher: { "@id": "https://ateliershreenu.com/#organization" },
            blogPost: allPosts.map((p) => ({
              "@type": "BlogPosting",
              "@id": `https://ateliershreenu.com/blog/${p.slug}/#article`,
              headline: p.title,
              url: `https://ateliershreenu.com/blog/${p.slug}/`,
              datePublished: p.publishedAt ?? p.createdAt,
              dateModified: p.updatedAt ?? p.publishedAt ?? p.createdAt,
            })),
          },
        ],
      };

  return (
    <main className="pt-[88px] pb-16">
      {blogGraph && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(blogGraph) }}
        />
      )}
      <div className="container-editorial">
        {/* Brand intro */}
        <section className="border-b border-charcoal/10 pb-10 mb-12">
          <p className="font-sans text-[11px] uppercase tracking-[0.14em] text-warm-grey mb-4">
            About the Studio
          </p>
          <p className="font-sans text-[15px] leading-relaxed text-charcoal/70 max-w-2xl">
            An Architecture and Interior Design practice based in Delhi NCR, working across
            residential, hospitality and commercial spaces across India with roots that reach
            back to 2012. Today, that practice continues as Atelier Shreenu, a studio led by
            Ranjeet and Shreenu Mukherjee, designing homes to be lived in, not staged. Design
            for those who live with intention.
          </p>
        </section>

        <div className="border-b border-charcoal/10 pb-12 mb-16">
          <p className="font-sans text-[11px] uppercase tracking-[0.14em] text-warm-grey mb-4">
            {activeCategory ? categoryLabel : "The Blog"}
          </p>
          <h1 className="font-serif text-[clamp(42px,5vw,72px)] leading-[1.1] text-charcoal max-w-3xl">
            {activeCategory
              ? `${categoryLabel}, ideas from the studio.`
              : "The Atelier Shreenu Blog"}
          </h1>
          {categoryMeta && (
            <p className="font-sans text-[15px] leading-relaxed text-charcoal/60 max-w-2xl mt-8">
              {categoryMeta.intro}
            </p>
          )}
        </div>

        {posts.length === 0 ? (
          <p className="font-sans text-charcoal/40 text-sm">
            No posts in {categoryLabel.toLowerCase()} yet.
          </p>
        ) : (
          <PostGrid posts={posts} page={page} />
        )}
      </div>
    </main>
  );
}
