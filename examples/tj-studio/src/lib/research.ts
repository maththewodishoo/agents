import { complete, getProviderSecret } from "./ai";
import { id, logActivity, now } from "./db";
import { ApiError } from "./http";
import type { ResearchSource } from "../shared";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^\[?::1\]?$/,
  /^10\./,
  /^127\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^\[?fc00:/i,
  /^\[?fe80:/i
];

const MAX_PAGE_BYTES = 900_000;
const MAX_TEXT_CHARS = 14_000;

export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(400, `Not a valid URL: ${raw}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ApiError(400, "Only http(s) URLs can be researched.");
  }
  const host = url.hostname;
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(host))) {
    throw new ApiError(400, "Private and loopback addresses are not allowed.");
  }
  return url;
}

export function extractReadableText(html: string): {
  title: string;
  text: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeEntities(stripTags(titleMatch[1])).trim()
    : "";
  const withoutHead = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const text = decodeEntities(stripTags(withoutHead))
    .replace(/\s+/g, " ")
    .trim();
  return { title, text: text.slice(0, MAX_TEXT_CHARS) };
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, " ");
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number(code))
    );
}

/** Fetches a page, following at most three redirects with the same URL policy. */
export async function fetchPage(
  rawUrl: string
): Promise<{ url: string; title: string; text: string }> {
  let url = assertPublicUrl(rawUrl);
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(url.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "user-agent":
          "TJAutonomousAIStudio/0.1 (+https://github.com/maththewodishoo/agents)",
        accept: "text/html,application/xhtml+xml,text/plain"
      }
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) break;
      url = assertPublicUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok) {
      throw new ApiError(
        502,
        `Fetching ${url.hostname} returned ${response.status}.`
      );
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (
      !/text\/html|text\/plain|application\/json|application\/xml/i.test(
        contentType
      )
    ) {
      throw new ApiError(
        415,
        `${url.hostname} returned ${contentType || "an unknown content type"}; only text pages can be researched.`
      );
    }
    const buffer = await response.arrayBuffer();
    const html = new TextDecoder().decode(buffer.slice(0, MAX_PAGE_BYTES));
    const readable = extractReadableText(html);
    return {
      url: url.toString(),
      title: readable.title || url.hostname,
      text: readable.text
    };
  }
  throw new ApiError(502, "Too many redirects while fetching that page.");
}

export function findUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/gi) ?? [];
  return [...new Set(matches.map((url) => url.replace(/[.,;:]+$/, "")))].slice(
    0,
    6
  );
}

interface SearchHit {
  title: string;
  url: string;
  content: string;
}

export async function searchWeb(
  env: Env,
  query: string
): Promise<{ provider: string; hits: SearchHit[] } | null> {
  const tavilyKey = await getProviderSecret(env, "tavily");
  if (tavilyKey) {
    const response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      signal: AbortSignal.timeout(25_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: tavilyKey,
        query,
        max_results: 5,
        search_depth: "basic"
      })
    });
    if (!response.ok) {
      throw new ApiError(502, `Tavily search failed (${response.status}).`);
    }
    const data = (await response.json()) as {
      results?: { title?: string; url?: string; content?: string }[];
    };
    return {
      provider: "tavily",
      hits: (data.results ?? [])
        .filter((hit) => hit.url)
        .map((hit) => ({
          title: hit.title ?? hit.url ?? "",
          url: hit.url ?? "",
          content: hit.content ?? ""
        }))
    };
  }

  const braveKey = await getProviderSecret(env, "brave");
  if (braveKey) {
    const response = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`,
      {
        signal: AbortSignal.timeout(25_000),
        headers: {
          accept: "application/json",
          "x-subscription-token": braveKey
        }
      }
    );
    if (!response.ok) {
      throw new ApiError(502, `Brave search failed (${response.status}).`);
    }
    const data = (await response.json()) as {
      web?: {
        results?: { title?: string; url?: string; description?: string }[];
      };
    };
    return {
      provider: "brave",
      hits: (data.web?.results ?? [])
        .filter((hit) => hit.url)
        .map((hit) => ({
          title: hit.title ?? hit.url ?? "",
          url: hit.url ?? "",
          content: hit.description ?? ""
        }))
    };
  }

  return null;
}

export async function runResearch(
  env: Env,
  input: { question: string; urls: string[]; model: string }
): Promise<{ summary: string; sources: ResearchSource[]; model: string }> {
  if (!env.AI && input.model.startsWith("@cf/")) {
    throw new ApiError(
      503,
      "Workers AI is unavailable; research needs a model."
    );
  }

  const urls = input.urls.length > 0 ? input.urls : findUrls(input.question);
  const sources: ResearchSource[] = [];
  const search =
    urls.length === 0 ? await searchWeb(env, input.question) : null;

  if (search) {
    for (const hit of search.hits) {
      sources.push({
        title: hit.title,
        url: hit.url,
        excerpt: hit.content.slice(0, 800)
      });
    }
  }

  for (const url of urls.slice(0, 4)) {
    const page = await fetchPage(url);
    sources.push({
      title: page.title,
      url: page.url,
      excerpt: page.text.slice(0, 4000)
    });
  }

  if (sources.length === 0) {
    throw new ApiError(
      400,
      "No sources available. Paste one or more https URLs, or add a Tavily or Brave search key in Settings → Providers."
    );
  }

  const corpus = sources
    .map(
      (source, index) =>
        `[${index + 1}] ${source.title}\nURL: ${source.url}\n${source.excerpt}`
    )
    .join("\n\n---\n\n");

  const summary = await complete(env, {
    model: input.model,
    system:
      "You are a rigorous research analyst. Summarise only from the supplied sources. " +
      "Cite sources inline as [1], [2]. Clearly separate facts from your own inference. " +
      "If the sources disagree, say so. End with 3 actionable next steps.",
    prompt: `Research question: ${input.question}\n\nSources:\n\n${corpus}`,
    maxTokens: 1600
  });

  await env.DB.prepare(
    "INSERT INTO research (id, question, summary, sources, model, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(
      id(),
      input.question.slice(0, 500),
      summary,
      JSON.stringify(sources),
      input.model,
      now()
    )
    .run();
  await logActivity(env, {
    kind: "research",
    title: `Researched: ${input.question.slice(0, 80)}`,
    detail: `${sources.length} source(s) · ${input.model}`,
    status: "success"
  });

  return { summary, sources, model: input.model };
}
