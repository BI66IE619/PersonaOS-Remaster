import { z } from "zod";
import { getUserId } from "@/lib/supabase/server";
import { fallbackAdvice, type WeatherSummary } from "@/lib/weather";

export const dynamic = "force-dynamic";

/**
 * Turns the day's forecast into one "how to dress" paragraph.
 *
 * Uses the same key, endpoint and model as the mentor (Wren) — OPENAI_API_KEY here
 * is the account the app is already pointed at — so there is one AI credential to
 * manage, not two.
 *
 * The rule-based sentence in lib/weather.ts is the floor: if the key is missing, the
 * model is slow, or the reply is unusable, this still answers with something concrete
 * rather than an error, because the forecast is already on screen and an empty advice
 * line would look broken. The model phrases; it does not reason about the numbers.
 */
const Body = z.object({
  location: z.string().max(120).default(""),
  date: z.string().max(20).default(""),
  condition: z.string().max(60).default(""),
  current: z.number().finite(),
  feels: z.number().finite(),
  high: z.number().finite(),
  low: z.number().finite(),
  rainPct: z.number().min(0).max(100),
  wind: z.number().min(0).max(500),
  uv: z.number().min(0).max(20),
  periods: z
    .array(
      z.object({
        key: z.string().max(20),
        label: z.string().max(20),
        temp: z.number().finite(),
        rainPct: z.number().min(0).max(100),
        code: z.number().int(),
      }),
    )
    .max(8)
    .default([]),
});

/** Same endpoint and model as the mentor, so one key serves both. */
const ENDPOINT = "https://api.openai.com/v1/responses";
const MODEL = "gpt-6-luna";
const INSTRUCTIONS = `You tell someone how to dress for the day from a forecast.

- Lead with layers. If the morning and afternoon differ a lot, say what to wear early and what to carry or take off later, e.g. "a hoodie for the 8am walk, t-shirt by the afternoon". If it is uniformly cold or warm, say so plainly and once.
- Call out rain with something waterproof, and high UV with sunscreen, when the numbers say so.
- Be concrete and specific to these temperatures and this condition. Do not greet, do not list, do not use emoji, do not repeat every number.
- Write for a teenager heading to school. Two or three sentences, no more.
- Temperatures are in Fahrenheit. Write °F, and do not convert to anything else.`;

function forecastText(s: WeatherSummary): string {
  const lines = [
    `Place: ${s.location}`,
    `Date: ${s.date}`,
    `Condition now: ${s.condition}`,
    `Now: ${s.current}°F, wind ${s.wind} mph, feels like ${s.feels}°F`,
    `Today: high ${s.high}°F, low ${s.low}°F, chance of rain ${s.rainPct}%, UV ${s.uv}`,
  ];
  for (const p of s.periods) {
    lines.push(`${p.label}: ${p.temp}°F apparent, ${p.rainPct}% rain`);
  }
  return lines.join("\n");
}

export async function POST(request: Request): Promise<Response> {
  if (!(await getUserId())) {
    return Response.json({ error: "Not signed in." }, { status: 401 });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid weather." }, { status: 400 });
  }
  const summary = parsed.data as WeatherSummary;
  const fallback = fallbackAdvice(summary);

  /* The mentor's key. Kept in one place so the two AI features never drift onto
     separate credentials. */
  const key = process.env.OPENAI_API_KEY;
  if (!key) return Response.json({ advice: fallback });

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        instructions: INSTRUCTIONS,
        input: `FORECAST\n\n${forecastText(summary)}\n\nSay how to dress for today.`,
        max_output_tokens: 300,
        reasoning: { effort: "low" },
        store: false,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return Response.json({ advice: fallback });
    const data = (await res.json().catch(() => null)) as unknown;
    const text = readText(data);
    return Response.json({ advice: text ? text.slice(0, 600) : fallback });
  } catch {
    return Response.json({ advice: fallback });
  }
}

/** Pull the text out of a Responses API payload, the same way the mentor does. */
function readText(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const output = (parsed as Record<string, unknown>).output;
  if (!Array.isArray(output)) return null;
  const text = output
    .flatMap((item) => (item && typeof item === "object" ? (item as Record<string, unknown>).content : null))
    .flatMap((c) => (c && typeof c === "object" ? [(c as Record<string, unknown>).text] : []))
    .filter((t): t is string => typeof t === "string")
    .join("")
    .trim();
  return text || null;
}
