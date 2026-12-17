export type AiMode = "split" | "breakdown";

const MAX_ITEMS = 12;
const MAX_ITEM_LENGTH = 120;

const PROMPTS: Record<AiMode, string> = {
  split: [
    "You turn a quick memo into a to-do list.",
    "Extract every concrete action from the memo. One action per item.",
    "Keep each item short (under 40 characters if Japanese), written as a plain action, no numbering, no emoji.",
    "Keep any deadline or time the memo gives for that action.",
    "Do not invent tasks that the memo does not imply.",
    "Write the items in the same language as the memo (an English memo gets English items).",
    'Answer only with JSON: {"tasks": ["..."]}',
  ].join("\n"),
  breakdown: [
    "You break one task into concrete next steps.",
    "Return 3 to 6 small, ordered steps that together complete the task.",
    "Keep each step short (under 40 characters if Japanese), written as a plain action, no numbering, no emoji.",
    "Write the steps in the same language as the task (an English task gets English steps).",
    'Answer only with JSON: {"tasks": ["..."]}',
  ].join("\n"),
};

const SCHEMA = {
  type: "object",
  properties: { tasks: { type: "array", items: { type: "string" } } },
  required: ["tasks"],
};

type AiRunner = { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };

/** Asks a Workers AI text model for a task list and normalizes the answer. */
export async function generateTasks(
  ai: AiRunner,
  model: string,
  text: string,
  mode: AiMode,
): Promise<string[]> {
  const result = await ai.run(model, {
    messages: [
      { role: "system", content: PROMPTS[mode] },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: SCHEMA },
    max_tokens: 600,
    temperature: 0.2,
    // Task extraction needs no chain of thought; skipping it keeps answers ~1s.
    chat_template_kwargs: { enable_thinking: false },
  });
  return cleanItems(extractList(result));
}

/** Pulls a string list out of whatever shape the model answered with. */
export function extractList(result: unknown): string[] {
  let body: unknown = result;
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const r = body as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
    // Older models answer in `response`; OpenAI-style ones in `choices`. Some send both.
    if (r.response !== undefined && r.response !== null && r.response !== "") body = r.response;
    else if (Array.isArray(r.choices)) body = r.choices[0]?.message?.content;
  }
  if (typeof body === "string") {
    const trimmed = body.trim();
    const jsonStart = trimmed.search(/[[{]/);
    if (jsonStart >= 0) {
      try {
        body = JSON.parse(trimmed.slice(jsonStart, Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]")) + 1));
      } catch {
        return trimmed.split(/\n+/);
      }
    } else {
      return trimmed.split(/\n+/);
    }
  }
  if (Array.isArray(body)) return body.filter((x): x is string => typeof x === "string");
  if (body && typeof body === "object") {
    const tasks = (body as { tasks?: unknown }).tasks;
    if (Array.isArray(tasks)) {
      return tasks
        .map((t) => (typeof t === "string" ? t : t && typeof t === "object" && "title" in t ? String((t as { title: unknown }).title) : ""))
        .filter(Boolean);
    }
  }
  return [];
}

export function cleanItems(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw
      .replace(/^\s*(?:[-*・•●]|\d+[.)、．]|[（(]?\d+[)）])\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_ITEM_LENGTH);
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** Deterministic stand-in for local development and tests (AI_MOCK=1). */
export function mockTasks(text: string, mode: AiMode): string[] {
  if (mode === "breakdown") {
    const base = text.trim().slice(0, 40);
    return [`${base}の準備`, `${base}を進める`, `${base}を確認`];
  }
  return cleanItems(text.split(/[\n、。,;]+/));
}
