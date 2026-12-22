import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  DeleteCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import { awsRegion, awsAccessKeyId, awsSecretAccessKey, dynamodbTableName } from "./aws-runtime-config";

const client = new DynamoDBClient({
  region: awsRegion,
  ...(awsAccessKeyId
    ? {
        credentials: {
          accessKeyId: awsAccessKeyId,
          secretAccessKey: awsSecretAccessKey,
        },
      }
    : {}),
});
const db = DynamoDBDocumentClient.from(client);
const TABLE = dynamodbTableName;

export type Post = {
  postId: string;
  createdAt: string;
  slug: string;
  title: string;
  content: string;
  excerpt: string;
  coverImage?: string;
  coverImageAlt?: string;
  status: "draft" | "published";
  publishedAt?: string;
  updatedAt?: string;
  tags?: string[];
  author?: "ranjeet" | "shreenu";
  /** SEO overrides — fall back to title / excerpt / own URL when empty. */
  seoTitle?: string;
  seoDescription?: string;
  canonicalUrl?: string;
  noindex?: boolean;
};

/** Fields the editor may clear; an empty string removes them from the item. */
const CLEARABLE_FIELDS = new Set([
  "seoTitle",
  "seoDescription",
  "canonicalUrl",
  "coverImageAlt",
]);

/** Posts that should be listed for search engines and AI crawlers. */
export function isIndexable(post: Post): boolean {
  return post.status === "published" && !post.noindex;
}

export type CreatePostInput = Omit<Post, "postId" | "createdAt">;
export type UpdatePostInput = Partial<Omit<Post, "postId" | "createdAt">>;

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

function normalizeSlug(slug: string): string {
  return slug
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export async function createPost(input: CreatePostInput): Promise<Post> {
  const postId = randomUUID();
  const createdAt = new Date().toISOString();
  const slug = normalizeSlug(input.slug || slugify(input.title));
  const post: Post = { ...input, postId, createdAt, slug };
  await db.send(new PutCommand({ TableName: TABLE, Item: post }));
  return post;
}

export async function getPostBySlug(slug: string): Promise<Post | null> {
  const target = slug.toLowerCase();
  const result = await db.send(
    new ScanCommand({
      TableName: TABLE,
    })
  );
  const items = (result.Items as Post[]) ?? [];
  return items.find((p) => p.slug?.toLowerCase() === target) ?? null;
}

export async function getPostById(
  postId: string,
  createdAt: string
): Promise<Post | null> {
  const result = await db.send(
    new GetCommand({ TableName: TABLE, Key: { postId, createdAt } })
  );
  return (result.Item as Post) ?? null;
}

export async function listPublishedPosts(): Promise<Post[]> {
  const result = await db.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: "status-publishedAt-index",
      KeyConditionExpression: "#status = :status",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":status": "published" },
      ScanIndexForward: false,
    })
  );
  return (result.Items as Post[]) ?? [];
}

export async function listAllPosts(): Promise<Post[]> {
  const result = await db.send(
    new ScanCommand({
      TableName: TABLE,
    })
  );
  const posts = (result.Items as Post[]) ?? [];
  return posts.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function updatePost(
  postId: string,
  createdAt: string,
  updates: UpdatePostInput
): Promise<void> {
  const normalized: UpdatePostInput = { ...updates };
  if (typeof normalized.slug === "string" && normalized.slug !== "") {
    normalized.slug = normalizeSlug(normalized.slug);
  }
  const removeKeys = Object.entries(normalized)
    .filter(([k, v]) => CLEARABLE_FIELDS.has(k) && v === "")
    .map(([k]) => k);
  const entries = Object.entries(normalized).filter(
    ([, v]) => v !== undefined && v !== ""
  );
  if (!entries.length && !removeKeys.length) return;
  normalized.updatedAt = new Date().toISOString();
  entries.push(["updatedAt", normalized.updatedAt]);

  const ExpressionAttributeNames: Record<string, string> = {};
  const ExpressionAttributeValues: Record<string, unknown> = {};
  const setParts: string[] = [];

  for (const key of removeKeys) {
    ExpressionAttributeNames[`#${key}`] = key;
  }
  for (const [key, value] of entries) {
    ExpressionAttributeNames[`#${key}`] = key;
    ExpressionAttributeValues[`:${key}`] = value;
    setParts.push(`#${key} = :${key}`);
  }

  await db.send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { postId, createdAt },
      UpdateExpression:
        `SET ${setParts.join(", ")}` +
        (removeKeys.length ? ` REMOVE ${removeKeys.map((k) => `#${k}`).join(", ")}` : ""),
      ExpressionAttributeNames,
      ExpressionAttributeValues,
    })
  );
}

export async function deletePost(
  postId: string,
  createdAt: string
): Promise<void> {
  await db.send(
    new DeleteCommand({ TableName: TABLE, Key: { postId, createdAt } })
  );
}
