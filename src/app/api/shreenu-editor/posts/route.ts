import { NextRequest, NextResponse } from "next/server";
import { listAllPosts, createPost } from "@/lib/dynamodb";
import { requireAuth } from "@/lib/auth";
import { revalidateBlogSurfaces } from "@/lib/revalidate-site";
import { crawlPost, shouldReject } from "@/lib/post-crawler";
import { normalizeHttpLinks } from "@/lib/utils";

export async function GET() {
  try {
    await requireAuth();
    const posts = await listAllPosts();
    return NextResponse.json(posts);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const raw = await req.json();
    const body = {
      ...raw,
      content: normalizeHttpLinks(raw.content),
      excerpt: normalizeHttpLinks(raw.excerpt),
      seoDescription: normalizeHttpLinks(raw.seoDescription),
    };

    const crawl = crawlPost({
      title: body.title ?? "",
      excerpt: body.excerpt ?? "",
      content: body.content ?? "",
      coverImage: body.coverImage,
      slug: body.slug,
      status: body.status,
    });
    if (shouldReject(crawl, process.env.POST_CRAWLER_MODE)) {
      return NextResponse.json(
        { error: "post-crawler blocks", blocks: crawl.blocks, warns: crawl.warns },
        { status: 400 },
      );
    }

    const post = await createPost(body);
    revalidateBlogSurfaces();
    return NextResponse.json(
      { ...post, crawl: { blocks: crawl.blocks, warns: crawl.warns } },
      { status: 201 },
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "Unauthorized")
      return NextResponse.json({ error: msg }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
