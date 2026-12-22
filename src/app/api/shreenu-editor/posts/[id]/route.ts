import { NextRequest, NextResponse } from "next/server";
import { updatePost, deletePost, getPostById } from "@/lib/dynamodb";
import { requireAuth } from "@/lib/auth";
import { revalidateBlogSurfaces } from "@/lib/revalidate-site";
import { crawlPost, shouldReject } from "@/lib/post-crawler";
import { normalizeHttpLinks } from "@/lib/utils";

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuth();
    const body = await req.json();
    const { createdAt, ...updates } = body;
    if (typeof updates.content === "string") {
      updates.content = normalizeHttpLinks(updates.content);
    }
    if (typeof updates.excerpt === "string") {
      updates.excerpt = normalizeHttpLinks(updates.excerpt);
    }
    if (typeof updates.seoDescription === "string") {
      updates.seoDescription = normalizeHttpLinks(updates.seoDescription);
    }

    // Merge existing row + incoming updates so partial PUTs still crawl the
    // full post state, not just the fields that changed.
    const existing = await getPostById(params.id, createdAt).catch(() => null);
    const merged = {
      title: updates.title ?? existing?.title ?? "",
      excerpt: updates.excerpt ?? existing?.excerpt ?? "",
      content: updates.content ?? existing?.content ?? "",
      coverImage: updates.coverImage ?? existing?.coverImage,
      slug: updates.slug ?? existing?.slug,
      status: updates.status ?? existing?.status,
    };
    const crawl = crawlPost(merged);
    if (shouldReject(crawl, process.env.POST_CRAWLER_MODE)) {
      return NextResponse.json(
        { error: "post-crawler blocks", blocks: crawl.blocks, warns: crawl.warns },
        { status: 400 },
      );
    }

    await updatePost(params.id, createdAt, updates);
    revalidateBlogSurfaces();
    return NextResponse.json({
      ok: true,
      crawl: { blocks: crawl.blocks, warns: crawl.warns },
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "Unauthorized")
      return NextResponse.json({ error: msg }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuth();
    const { createdAt } = await req.json();
    await deletePost(params.id, createdAt);
    revalidateBlogSurfaces();
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "Unauthorized")
      return NextResponse.json({ error: msg }, { status: 401 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
