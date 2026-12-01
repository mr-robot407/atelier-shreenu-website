// Publish-step guard for blog posts (241126 §8).
//
// Runs on every create + update in /api/shreenu-editor/posts*. Reports two
// categories per post:
//   - blocks: hard brand-rule violations. Post cannot publish.
//   - warns:  shape/length rules. Post can publish; shown to Ranjeet.
//
// Ships in warn-mode by default (POST_CRAWLER_MODE env unset). Once Ranjeet
// has seen one clean run, set POST_CRAWLER_MODE=enforce in Amplify to flip
// blocks on. Spec §11.7.
//
// Pure functions only. Does not write to the CMS, does not rewrite copy,
// does not send email. Reports violations with a short snippet so the
// editor UI can highlight them.

export type CrawlIssue = {
  rule: string;
  field: "title" | "excerpt" | "content" | "coverImage" | "slug" | "structure";
  message: string;
  snippet?: string;
};

export type CrawlResult = {
  blocks: CrawlIssue[];
  warns: CrawlIssue[];
};

export type CrawlInput = {
  title: string;
  excerpt: string;
  content: string;
  coverImage?: string;
  slug?: string;
  status?: string;
};

// ── Shared regexes ─────────────────────────────────────────────────────────

// Em dash / en dash anywhere inside a sentence, OR space-hyphen-space (hyphen
// used as a dash). We exempt list markers at the start of a line: the markdown
// "- " bullet in llms.txt is not a dash.
const DASH_INLINE = /[–—]|(?<=\S) - (?=\S)/;
const DASH_INLINE_GLOBAL = /[–—]|(?<=\S) - (?=\S)/g;

// Phone patterns — at least 8 digits with optional separators.
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/;

// Fee / money vocabulary that must never appear in generated fields.
const FEE_WORDS =
  /\b(?:fee|fees|paid|pay|price|pricing|cost(?:s)?|charge(?:s|d)?|rupee(?:s)?|rupees?|Rs\.?|INR|lakh(?:s)?|crore(?:s)?|per sq ft|per square foot|quote|quotation)\b/i;

// "By The Vrindavan Project" naming violation (outside quoted press headlines).
const BY_TVP = /\bby The Vrindavan Project\b/i;

// Banned adjectives + phrases (standing brand list).
const BANNED_WORDS =
  /\b(?:commission|sustainable|deliberate|considered|delve|tapestry|testament to|decorator)\b/i;

// Material-provenance shorthand that was retired as positioning.
const RAMMED_EARTH = /\brammed earth\b/i;

// Client surname that must never appear.
const BHATIA = /\bBhatia\b/;

// Photographer credit lines in blog bodies.
const PHOTO_CREDIT =
  /\b(?:Photo(?:graph(?:s|y)?)?|Shot by|Images by|Credit(?:s)?)\s*:\s*/i;

// Plain http:// anchors inside the rendered post (not the protocol-less
// trailing match on a word like "http:// should never land in body").
const HTTP_ANCHOR = /href=["']http:\/\//i;

// Banned long-form name/title combos.
const SHREENU_ARCHITECT = /\bShreenu[^.]*?\barchitect\b/i;
const PRINCIPAL_DESIGNER = /\bPrincipal Designer\b/;
const HILLOCK_HABITAT = /\bHillock Habitat\b/;

// WhatsApp link exception for phone pattern.
const WHATSAPP_HREF = /href=["'][^"']*wa\.me\/\d+/gi;

// ── Helpers ───────────────────────────────────────────────────────────────

function stripTags(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function snippetAround(haystack: string, re: RegExp, pad = 40): string {
  const m = haystack.match(re);
  if (!m || m.index === undefined) return "";
  const start = Math.max(0, m.index - pad);
  const end = Math.min(haystack.length, m.index + m[0].length + pad);
  return `${start > 0 ? "…" : ""}${haystack.slice(start, end)}${end < haystack.length ? "…" : ""}`;
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

// Pull alt text values from HTML.
function extractAlts(html: string): string[] {
  const alts: string[] = [];
  const re = /<img\b[^>]*\balt\s*=\s*(["'])([^"']*?)\1/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) alts.push(m[2]);
  return alts;
}

// Count headings by level.
function countHeadings(html: string): { h1: number; h2: number } {
  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  const h2 = (html.match(/<h2\b/gi) ?? []).length;
  return { h1, h2 };
}

// First rendered paragraph of post body.
function firstParagraph(html: string): string {
  const m = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  if (!m) return stripTags(html).slice(0, 400);
  return stripTags(m[1]);
}

// Strip WhatsApp links before phone detection so our one exception doesn't
// trip the phone rule.
function phoneSearchBody(html: string): string {
  return html.replace(WHATSAPP_HREF, "");
}

// Allow the fixed history sentence that legitimately carries dates in
// parentheses without surrounding commas as dashes.
function cleanForDashCheck(text: string): string {
  // Quoted press headlines live in <em>, <blockquote>, or <cite> — exempt
  // em dashes inside them. Spec §8.2 "except quoted press headlines".
  return text.replace(/<(em|cite|blockquote|q)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
}

// ── Rule runners ──────────────────────────────────────────────────────────

function pushIf(
  bucket: CrawlIssue[],
  pred: boolean,
  issue: CrawlIssue,
): void {
  if (pred) bucket.push(issue);
}

function checkDashes(blocks: CrawlIssue[], input: CrawlInput, bodyText: string) {
  // Generated fields: title, excerpt, alt text — fully banned.
  pushIf(blocks, DASH_INLINE.test(input.title), {
    rule: "dash_inline",
    field: "title",
    message: "Em dash, en dash, or ' - ' is banned in titles.",
    snippet: snippetAround(input.title, DASH_INLINE),
  });
  pushIf(blocks, DASH_INLINE.test(input.excerpt), {
    rule: "dash_inline",
    field: "excerpt",
    message: "Em dash, en dash, or ' - ' is banned in excerpts.",
    snippet: snippetAround(input.excerpt, DASH_INLINE),
  });

  for (const alt of extractAlts(input.content)) {
    if (DASH_INLINE.test(alt)) {
      blocks.push({
        rule: "dash_inline",
        field: "content",
        message: "Em dash in image alt text.",
        snippet: alt,
      });
      break;
    }
  }

  // Body: scan the cleaned text (no press-headline exemptions).
  const bodyScan = cleanForDashCheck(input.content);
  const bodyScanText = stripTags(bodyScan);
  if (DASH_INLINE.test(bodyScanText)) {
    blocks.push({
      rule: "dash_inline",
      field: "content",
      message: "Em dash, en dash, or ' - ' inside sentence in post body.",
      snippet: snippetAround(bodyScanText, DASH_INLINE_GLOBAL),
    });
  }
}

function checkPhone(blocks: CrawlIssue[], input: CrawlInput) {
  const text = stripTags(phoneSearchBody(input.content));
  pushIf(blocks, PHONE.test(text), {
    rule: "phone",
    field: "content",
    message: "Phone number pattern in body. Only the wa.me link is allowed.",
    snippet: snippetAround(text, PHONE),
  });
  pushIf(blocks, PHONE.test(input.title), {
    rule: "phone",
    field: "title",
    message: "Phone number in title.",
    snippet: snippetAround(input.title, PHONE),
  });
  pushIf(blocks, PHONE.test(input.excerpt), {
    rule: "phone",
    field: "excerpt",
    message: "Phone number in excerpt.",
    snippet: snippetAround(input.excerpt, PHONE),
  });
}

function checkFeeWords(
  blocks: CrawlIssue[],
  warns: CrawlIssue[],
  input: CrawlInput,
  bodyText: string,
) {
  // Generated fields → Block.
  if (FEE_WORDS.test(input.title)) {
    blocks.push({
      rule: "fee_words",
      field: "title",
      message: "Fee language in title (public text carries no fee info).",
      snippet: snippetAround(input.title, FEE_WORDS),
    });
  }
  if (FEE_WORDS.test(input.excerpt)) {
    blocks.push({
      rule: "fee_words",
      field: "excerpt",
      message:
        "Fee language in excerpt. Post will also be held out of llms.txt / feed / sitemap until this is fixed.",
      snippet: snippetAround(input.excerpt, FEE_WORDS),
    });
  }
  for (const alt of extractAlts(input.content)) {
    if (FEE_WORDS.test(alt)) {
      blocks.push({
        rule: "fee_words",
        field: "content",
        message: "Fee language in image alt text.",
        snippet: alt,
      });
      break;
    }
  }

  // Body → Warn (Ranjeet decides per post, D12/D13 are open).
  if (FEE_WORDS.test(bodyText)) {
    warns.push({
      rule: "fee_words_body",
      field: "content",
      message:
        "Fee / payment language in post body. Leave as-is if the post is the paid-consultation or farmhouse-guide (D12/D13); otherwise rewrite.",
      snippet: snippetAround(bodyText, FEE_WORDS),
    });
  }
}

function checkNaming(
  blocks: CrawlIssue[],
  warns: CrawlIssue[],
  input: CrawlInput,
  bodyText: string,
) {
  if (BY_TVP.test(input.title)) {
    blocks.push({
      rule: "by_tvp",
      field: "title",
      message:
        "`by The Vrindavan Project` in a generated field. Use plain Atelier Shreenu.",
      snippet: snippetAround(input.title, BY_TVP),
    });
  }
  if (BY_TVP.test(input.excerpt)) {
    blocks.push({
      rule: "by_tvp",
      field: "excerpt",
      message: "`by The Vrindavan Project` in excerpt.",
      snippet: snippetAround(input.excerpt, BY_TVP),
    });
  }
  if (BY_TVP.test(bodyText)) {
    warns.push({
      rule: "by_tvp_body",
      field: "content",
      message:
        "`by The Vrindavan Project` in body. Rewrite to plain Atelier Shreenu or the fixed history sentence unless quoting a press headline.",
      snippet: snippetAround(bodyText, BY_TVP),
    });
  }

  if (SHREENU_ARCHITECT.test(bodyText)) {
    warns.push({
      rule: "shreenu_architect",
      field: "content",
      message: "Shreenu is Co-founder & Interior Designer, not architect.",
    });
  }
  if (PRINCIPAL_DESIGNER.test(input.title) || PRINCIPAL_DESIGNER.test(bodyText)) {
    warns.push({
      rule: "principal_designer",
      field: PRINCIPAL_DESIGNER.test(input.title) ? "title" : "content",
      message: "Avoid the title Principal Designer.",
    });
  }
  if (HILLOCK_HABITAT.test(bodyText)) {
    warns.push({
      rule: "hillock_habitat",
      field: "content",
      message:
        "`Hillock Habitat` only valid when citing the Architecture+Design March 2021 article. Otherwise use `Holmwood, Mussoorie`.",
    });
  }
}

function checkBannedWords(blocks: CrawlIssue[], input: CrawlInput, bodyText: string) {
  const targets: Array<[string, string]> = [
    [input.title, "title"],
    [input.excerpt, "excerpt"],
    [bodyText, "content"],
  ];
  for (const alt of extractAlts(input.content)) targets.push([alt, "content"]);

  for (const [text, field] of targets) {
    if (BANNED_WORDS.test(text)) {
      blocks.push({
        rule: "banned_words",
        field: field as CrawlIssue["field"],
        message:
          "Banned word (commission, sustainable, deliberate, considered, delve, tapestry, testament to, decorator).",
        snippet: snippetAround(text, BANNED_WORDS),
      });
      break;
    }
  }
}

function checkRammedEarth(blocks: CrawlIssue[], input: CrawlInput) {
  const fields: Array<[string, CrawlIssue["field"]]> = [
    [input.title, "title"],
    [input.excerpt, "excerpt"],
    [input.slug ?? "", "slug"],
  ];
  for (const [val, field] of fields) {
    if (RAMMED_EARTH.test(val)) {
      blocks.push({
        rule: "rammed_earth",
        field,
        message:
          "`rammed earth` cannot be used as positioning in generated fields.",
      });
      return;
    }
  }
  for (const alt of extractAlts(input.content)) {
    if (RAMMED_EARTH.test(alt)) {
      blocks.push({
        rule: "rammed_earth",
        field: "content",
        message: "`rammed earth` in image alt text.",
      });
      return;
    }
  }
}

function checkBhatia(blocks: CrawlIssue[], input: CrawlInput, bodyText: string) {
  if (BHATIA.test(input.title) || BHATIA.test(input.excerpt) || BHATIA.test(bodyText)) {
    blocks.push({
      rule: "client_surname",
      field: BHATIA.test(input.title)
        ? "title"
        : BHATIA.test(input.excerpt)
          ? "excerpt"
          : "content",
      message: "Client surname `Bhatia` must never appear. Replace with `Vrindavan Farm`.",
    });
  }
}

function checkPhotoCredits(blocks: CrawlIssue[], input: CrawlInput, bodyText: string) {
  if (PHOTO_CREDIT.test(bodyText)) {
    blocks.push({
      rule: "photo_credit",
      field: "content",
      message:
        "Photographer credit lines are not published for now (spec §2). Remove `Photograph:` / `Photo by` / `Credit:` lines.",
      snippet: snippetAround(bodyText, PHOTO_CREDIT),
    });
  }
}

function checkHttpAnchors(blocks: CrawlIssue[], input: CrawlInput) {
  if (HTTP_ANCHOR.test(input.content)) {
    blocks.push({
      rule: "http_anchor",
      field: "content",
      message: "Plain `http://` link in body. Change to `https://`.",
    });
  }
}

function checkAltText(blocks: CrawlIssue[], input: CrawlInput) {
  const re = /<img\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input.content))) {
    const tag = m[0];
    const attrs = m[1];
    const altMatch = attrs.match(/\balt\s*=\s*(["'])([^"']*)\1/i);
    const dataDecorative = /\bdata-decorative\s*=\s*(["'])(true|1|yes)\1/i.test(attrs);
    const alt = altMatch?.[2] ?? "";
    if (dataDecorative) {
      if (alt.length !== 0) {
        blocks.push({
          rule: "alt_decorative",
          field: "content",
          message: "Decorative image must have alt=\"\".",
          snippet: tag,
        });
        return;
      }
      continue;
    }
    if (alt.trim().length < 8) {
      blocks.push({
        rule: "alt_too_short",
        field: "content",
        message:
          "Image alt text under 8 characters. Describe subject, place, material (e.g. `Garden Home, a 2,500 square foot off grid brick farmhouse in Sohna, exterior.`).",
        snippet: tag,
      });
      return;
    }
  }
}

function checkTitleLength(warns: CrawlIssue[], input: CrawlInput) {
  if (input.title.length > 65) {
    warns.push({
      rule: "title_length",
      field: "title",
      message: `Title is ${input.title.length} chars (over 65). The generator will trim the brand suffix.`,
    });
  }
}

function checkExcerptLength(warns: CrawlIssue[], input: CrawlInput) {
  const len = input.excerpt.length;
  if (len < 120 || len > 155) {
    warns.push({
      rule: "excerpt_length",
      field: "excerpt",
      message: `Excerpt is ${len} chars; target is 120 to 155.`,
    });
  }
}

function checkLeadParagraph(warns: CrawlIssue[], input: CrawlInput) {
  const first = firstParagraph(input.content);
  const wc = wordCount(first);
  if (wc < 40 || wc > 60) {
    warns.push({
      rule: "lead_length",
      field: "content",
      message: `First paragraph is ${wc} words; target is 40 to 60 (answer-first rule).`,
    });
  }
  if (!/Atelier Shreenu/.test(first)) {
    warns.push({
      rule: "lead_names_studio",
      field: "content",
      message: "First paragraph should name `Atelier Shreenu` (answer-first rule).",
    });
  }
}

function checkHeadingStructure(warns: CrawlIssue[], input: CrawlInput) {
  const { h1, h2 } = countHeadings(input.content);
  if (h1 > 1) {
    warns.push({
      rule: "h1_count",
      field: "structure",
      message: `Post body has ${h1} h1 tags; the page title is already an h1.`,
    });
  }
  if (h2 < 2) {
    warns.push({
      rule: "h2_count",
      field: "structure",
      message: `Post body has ${h2} h2 heading(s); target is at least 2.`,
    });
  }
}

// ── Entry point ───────────────────────────────────────────────────────────

export function crawlPost(input: CrawlInput): CrawlResult {
  const blocks: CrawlIssue[] = [];
  const warns: CrawlIssue[] = [];
  const bodyText = stripTags(input.content);

  checkDashes(blocks, input, bodyText);
  checkPhone(blocks, input);
  checkFeeWords(blocks, warns, input, bodyText);
  checkNaming(blocks, warns, input, bodyText);
  checkBannedWords(blocks, input, bodyText);
  checkRammedEarth(blocks, input);
  checkBhatia(blocks, input, bodyText);
  checkPhotoCredits(blocks, input, bodyText);
  checkHttpAnchors(blocks, input);
  checkAltText(blocks, input);
  checkTitleLength(warns, input);
  checkExcerptLength(warns, input);
  checkLeadParagraph(warns, input);
  checkHeadingStructure(warns, input);

  return { blocks, warns };
}

// Caller policy: in warn mode, ship the result and never reject. In enforce
// mode, reject the save when blocks.length > 0. Defaults to warn mode so the
// crawler can be deployed and observed before it starts rejecting writes.
export function shouldReject(result: CrawlResult, mode: string | undefined): boolean {
  return mode === "enforce" && result.blocks.length > 0;
}
