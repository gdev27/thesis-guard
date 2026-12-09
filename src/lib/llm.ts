import type { Claim, EvidenceItem } from "./citation";
import { validateClaims } from "./citation";

export async function adversarialMemo(
  evidence: EvidenceItem[],
  thesis: string,
): Promise<{ claims: Claim[]; rejected: unknown[]; status: string }> {
  const key = process.env.LLM_API_KEY;
  if (!key) {
    return { claims: [], rejected: [], status: "llm_skipped_no_key" };
  }
  const base = (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.LLM_MODEL ?? "gpt-4o-mini";

  const compact = evidence.map((e) => ({
    id: e.id,
    label: e.label,
    value: typeof e.value === "string" ? e.value.slice(0, 280) : e.value,
  }));

  const system = `You are a devil's advocate for a trader's manual thesis. Use ONLY the evidence packet. Return JSON {"claims":[{"text":"...","evidenceIds":["id1"]}]}. Every number in text MUST appear in the cited evidence values. No TA jargon invented. Max 6 claims.`;

  async function once(extra?: string) {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: JSON.stringify({ thesis, evidence: compact, note: extra ?? null }),
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(content) as { claims?: Claim[] };
    return parsed.claims ?? [];
  }

  try {
    let claims = await once();
    let checked = validateClaims(claims, evidence);
    if (checked.rejected.length) {
      claims = await once(
        `Retry. Remove uncited numbers. Prior rejects: ${JSON.stringify(checked.rejected)}`,
      );
      checked = validateClaims(claims, evidence);
    }
    return {
      claims: checked.ok,
      rejected: checked.rejected,
      status: checked.rejected.length ? "partial_after_retry" : "ok",
    };
  } catch (e) {
    return {
      claims: [],
      rejected: [{ reason: e instanceof Error ? e.message : "llm_error" }],
      status: "llm_failed",
    };
  }
}
