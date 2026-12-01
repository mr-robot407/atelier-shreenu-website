import type { MetadataRoute } from "next";
import { listPublishedPosts, isIndexable, type Post } from "@/lib/dynamodb";
import { filterRedirectedSlugs } from "@/lib/blog-redirects";

export const revalidate = 3600;

const BASE_URL = "https://ateliershreenu.com";

function postTimestamp(post: Post): Date {
  const iso =
    post.updatedAt ?? post.publishedAt ?? post.createdAt ?? new Date().toISOString();
  return new Date(iso);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let posts: Post[] = [];
  try {
    posts = filterRedirectedSlugs(await listPublishedPosts()).filter(isIndexable);
  } catch (err) {
    console.error("sitemap: failed to load posts", err);
  }

  const newestPostTime = posts.length ? postTimestamp(posts[0]) : new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/`, lastModified: newestPostTime },
    { url: `${BASE_URL}/blog/`, lastModified: newestPostTime },
    { url: `${BASE_URL}/book/`, lastModified: newestPostTime },
  ];

  const postEntries: MetadataRoute.Sitemap = posts.map((post) => ({
    url: `${BASE_URL}/blog/${post.slug}/`,
    lastModified: postTimestamp(post),
  }));

  return [...staticEntries, ...postEntries];
}
