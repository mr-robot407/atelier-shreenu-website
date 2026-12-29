import Link from "next/link";
import PostCard from "@/components/blog/PostCard";
import type { Post } from "@/lib/dynamodb";

type Props = {
  posts: Post[];
  page: number;
  pageSize?: number;
  basePath?: string;
};

const DEFAULT_PAGE_SIZE = 12;

export function PostGrid({
  posts,
  page,
  pageSize = DEFAULT_PAGE_SIZE,
  basePath = "/blog/",
}: Props) {
  const totalPages = Math.max(1, Math.ceil(posts.length / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * pageSize;
  const shown = posts.slice(start, start + pageSize);

  const hrefForPage = (n: number) =>
    n <= 1 ? basePath : `${basePath}?page=${n}`;

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-charcoal/10">
        {shown.map((post, i) => (
          <PostCard key={post.postId} post={post} priority={i === 0} />
        ))}
        {shown.length % 2 !== 0 && <div className="bg-parchment" />}
      </div>

      {totalPages > 1 && (
        <nav
          aria-label="Blog pagination"
          className="mt-14 flex items-center justify-center gap-6 font-sans text-[11px] uppercase tracking-[0.12em]"
        >
          {current > 1 && (
            <Link
              href={hrefForPage(current - 1)}
              className="text-charcoal/60 hover:text-burgundy"
              rel="prev"
            >
              ← Newer
            </Link>
          )}
          <span className="text-charcoal/40">
            Page {current} of {totalPages}
          </span>
          {current < totalPages && (
            <Link
              href={hrefForPage(current + 1)}
              className="text-charcoal/60 hover:text-burgundy"
              rel="next"
            >
              Older →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
