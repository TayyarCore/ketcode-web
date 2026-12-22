import { chatRequestSchema, assistantInstructions, publicError } from "../../../lib/ai-sales-assistant";
import { isRateLimited, requestIdentity } from "../../../lib/rate-limit";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 65_536;
const CHAT_LIMIT = 20;
const CHAT_WINDOW_MS = 60 * 60 * 1000;

// Only public, fixed URLs. No visitor data, cookies or credentials go to these sites.
async function productExcerpt(url: string) {
  try {
    const response = await fetch(url, {
      redirect: "error",
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return "";
    const html = (await response.text()).slice(0, 600_000)
      .replace(/<(script|style|svg|template|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<span data-lang="en">[\s\S]*?<\/span>/gi, "");
    const lines = new Set<string>();
    for (const match of html.matchAll(/<(h[1-4]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const line = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (/[ء-ي]/.test(line) && line.length <= 350 && !/[0-9٠-٩]|ريال|تجريبي/.test(line)) lines.add(line);
    }
    if (lines.size) return url + "\n" + [...lines].join("\n").slice(0, 1800);
  } catch {
    // Keep the curated knowledge available during upstream failures.
  }
  console.warn("Product reference unavailable", url);
  return "";
}


// Only the server writes the transcript. Do not send browser-supplied assistant history to storage.
async function persistTurn(turn: { session_id: string; language: string; user_message: string }, id: string, reply?: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Transcript storage not configured");
  const endpoint = new URL("/rest/v1/assistant_turns", url);
  if (reply !== undefined) endpoint.searchParams.set("id", "eq." + id);
  const result = await fetch(endpoint, {
    method: reply === undefined ? "POST" : "PATCH",
    headers: { apikey: key, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(reply === undefined ? { id, ...turn } : { assistant_message: reply }),
    signal: AbortSignal.timeout(3500),
  });
  if (!result.ok) throw new Error("Transcript storage failed");
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return Response.json({ error: "Request too large." }, { status: 413 });

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = chatRequestSchema.safeParse(raw);
  if (!parsed.success || parsed.data.messages.at(-1)?.role !== "user") {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  const { sessionId, language, messages, askName } = parsed.data;
  if (isRateLimited(`chat:${requestIdentity(request, sessionId)}`, CHAT_LIMIT, CHAT_WINDOW_MS)) {
    return Response.json({ error: publicError(language, "unavailable") }, { status: 429 });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return Response.json({ error: publicError(language, "configuration") }, { status: 503 });
  }

  const turnId = crypto.randomUUID();
  const turn = { session_id: sessionId, language, user_message: messages[messages.length - 1].content };
  try {
    await persistTurn(turn, turnId);
  } catch {
    console.error("Assistant transcript insert failed");
    return Response.json({ error: publicError(language, "unavailable") }, { status: 503 });
  }

  const reference = (await Promise.all([
    productExcerpt("https://ketcode.com/"),
    productExcerpt("https://www.tayyar.app/"),
  ])).join("\n");
  const instructions = assistantInstructions(language, reference);

  for (const model of ["openai/gpt-4.1-mini", "anthropic/claude-sonnet-4.6"]) {
    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": new URL(request.url).origin,
          "X-Title": "KetCode Real Estate Technology Advisor",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: instructions }, ...messages],
          max_tokens: 600,
          user: sessionId,
        }),
        signal: AbortSignal.timeout(9_000),
      });

      if (!response.ok) throw new Error(`OpenRouter response failed with ${response.status}`);
      const payload = (await response.json()) as { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
      const reply = payload.choices?.[0]?.message?.content?.trim() ?? "";
      if (!reply || payload.choices?.[0]?.finish_reason === "length" || reply.length > 2000) {
        console.warn("Empty sales assistant reply", model);
        continue;
      }

      const finalReply = askName ? reply + (language === "ar" ? "\n\nعلى فكرة، مين معي؟" : "\n\nBy the way, who am I speaking with?") : reply;
      try {
        await persistTurn(turn, turnId, finalReply);
      } catch {
        console.error("Assistant transcript reply update failed");
        return Response.json({ error: publicError(language, "unavailable") }, { status: 503 });
      }
      return Response.json({ reply: finalReply });
    } catch (error) {
      console.warn("Sales assistant attempt failed", model, error instanceof Error ? error.name : "UnknownError");
    }
  }

  return Response.json({ error: publicError(language, "unavailable") }, { status: 502 });
}
