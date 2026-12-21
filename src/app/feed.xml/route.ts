import { listPublishedPosts, isIndexable, type Post } from "@/lib/dynamodb";
import { filterRedirectedSlugs } from "@/lib/blog-redirects";

export const revalidate = 3600;

const SITE_URL = "https://ateliershreenu.com";
const FEED_ID = `${SITE_URL}/feed.xml`;

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const AUTHOR_NAMES = {
  ranjeet: "Ranjeet Mukherjee",
  shreenu: "Shreenu Mukherjee",
};

const CATEGORY_LABELS: Record<string, string> = {
  design: "Design",
  lifestyle: "Lifestyle",
  insights: "Insights",
  farmhouses: "Farmhouses",
};

function postTimestamp(post: Post): string {
  return post.updatedAt ?? post.publishedAt ?? post.createdAt ?? new Date().toISOString();
}

export async function GET() {
  let posts = await listPublishedPosts().catch(() => []);
  posts = filterRedirectedSlugs(posts).filter(isIndexable);

  const feedUpdated = posts.length
    ? postTimestamp(posts[0])
    : new Date().toISOString();

  const entries = posts
    .map((post) => {
      const url = `${SITE_URL}/blog/${post.slug}/`;
      const published = post.publishedAt ?? post.createdAt;
      const modified = postTimestamp(post);
      const authorName = AUTHOR_NAMES[post.author ?? "ranjeet"];
      const categorySlug = post.tags?.[0] ?? "";
      const categoryLabel = CATEGORY_LABELS[categorySlug] ?? categorySlug;
      const summary = escapeXml(post.excerpt ?? "");
      // Atom <content type="html"> carries the full post body so readers that
      // want the whole piece don't have to re-fetch the page.
      const contentHtml = escapeXml(post.content ?? "");
      return `  <entry>
    <title>${escapeXml(post.title)}</title>
    <link rel="alternate" type="text/html" href="${url}" />
    <id>${url}</id>
    <published>${published}</published>
    <updated>${modified}</updated>
    <author><name>${escapeXml(authorName)}</name></author>${
      categoryLabel
        ? `
    <category term="${escapeXml(categorySlug)}" label="${escapeXml(categoryLabel)}" />`
        : ""
    }
    <summary>${summary}</summary>
    <content type="html">${contentHtml}</content>
  </entry>`;
    })
    .join("\n");

  const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-IN">
  <title>The Atelier Shreenu Blog</title>
  <subtitle>Notes on second homes and interiors from the studio.</subtitle>
  <link rel="alternate" type="text/html" href="${SITE_URL}/blog/" />
  <link rel="self" type="application/atom+xml" href="${FEED_ID}" />
  <id>${FEED_ID}</id>
  <updated>${feedUpdated}</updated>
  <author><name>Atelier Shreenu</name><email>info@ateliershreenu.com</email></author>
  <rights>© ${new Date().getFullYear()} Atelier Shreenu</rights>
${entries}
</feed>
`;

  return new Response(atom, {
    headers: {
      "Content-Type": "application/atom+xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
