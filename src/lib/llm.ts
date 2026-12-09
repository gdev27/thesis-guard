import type { AdversarialMemo, EvidencePacket, ThesisInput } from "./types";

const SYSTEM = `You are the adversarial reviewer for ThesisGuard.
You do not do technical analysis. You do not forecast price, name chart patterns, or invent indicators.
You only argue against the submitted thesis using the evidence packet.
Every number you write must be copied from the cited evidence item text. Do not round, rescale, or convert units.
If a point cannot be made with those exact numbers, say it without a number.
Return JSON only: {"summary": string, "claims": [{"id": string, "text": string, "citations": string[]}]}
citations are evidence ids. A claim that contains a number must cite the items that contain that number.
The summary may repeat only numbers that appear in cited evidence.`;

export function llmConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY);
}

export function memoPrompt(
  thesis: ThesisInput,
  packet: EvidencePacket,
  priorErrors: string[],
): string {
  const evidence = packet.items
    .map((item) => `${item.id} | ${item.source} | ${item.text}`)
    .join("\n");
  const gaps = packet.gaps.map((gap) => `${gap.source}: ${gap.error}`).join("\n");
  const retry =
    priorErrors.length > 0
      ? `\nThe previous draft failed the citation check. Fix every error. Do not add numbers that are not in the cited lines.\n${priorErrors.map((error) => `- ${error}`).join("\n")}\n`
      : "";
  return `Thesis to attack (not evidence):
asset ${thesis.asset} ${thesis.side}
prose: ${thesis.thesis}

Evidence packet:
${evidence || "(empty)"}

Gaps:
${gaps || "(none)"}
${retry}
Write the adversarial memo JSON.`;
}

export function parseMemo(raw: string): AdversarialMemo {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model did not return JSON");
  const parsed = JSON.parse(trimmed.slice(start, end + 1)) as unknown;
  if (!parsed || typeof parsed !== "object") throw new Error("Model JSON was not an object");
  const record = parsed as Record<string, unknown>;
  if (typeof record.summary !== "string") throw new Error("Model JSON missing summary");
  if (!Array.isArray(record.claims)) throw new Error("Model JSON missing claims");
  const claims = record.claims.map((claim, index) => {
    if (!claim || typeof claim !== "object") throw new Error(`Claim ${index + 1} was not an object`);
    const row = claim as Record<string, unknown>;
    if (typeof row.text !== "string") throw new Error(`Claim ${index + 1} missing text`);
    const citations = Array.isArray(row.citations)
      ? row.citations.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
    return {
      id: typeof row.id === "string" && row.id ? row.id : `c${index + 1}`,
      text: row.text,
      citations,
    };
  });
  return { summary: record.summary, claims };
}

export async function completeMemo(system: string, user: string): Promise<string> {
  const key = process.env.LLM_API_KEY;
  if (!key) throw new Error("LLM_API_KEY is not set");
  const model = process.env.LLM_MODEL;
  if (!model) throw new Error("LLM_MODEL is not set");
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`LLM ${res.status}: ${body.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("LLM returned an empty message");
  return content;
}

export { SYSTEM as MEMO_SYSTEM };
