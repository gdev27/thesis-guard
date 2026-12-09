/**
 * Extract numeric literals from text (ints/decimals, optional % and $).
 * Used to ensure LLM claims only use numbers present in cited evidence.
 */
export function extractNumbers(text: string): string[] {
  const matches = text.match(/-?\d+(?:\.\d+)?/g) ?? [];
  return matches.map((m) => normalizeNum(m));
}

function normalizeNum(s: string): string {
  const n = Number(s);
  if (!Number.isFinite(n)) return s;
  // strip trailing zeros via Number→string
  return String(n);
}

export type EvidenceItem = { id: string; value: unknown; label?: string };

export function evidenceNumberPool(items: EvidenceItem[]): Set<string> {
  const set = new Set<string>();
  for (const item of items) {
    collect(item.value, set);
  }
  return set;
}

function collect(v: unknown, set: Set<string>) {
  if (typeof v === "number" && Number.isFinite(v)) {
    set.add(String(v));
    set.add(String(Math.round(v * 100) / 100));
    set.add(String(Math.round(v * 10) / 10));
    set.add(String(Math.round(v)));
    return;
  }
  if (typeof v === "string") {
    for (const n of extractNumbers(v)) set.add(n);
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) collect(x, set);
    return;
  }
  if (v && typeof v === "object") {
    for (const x of Object.values(v as Record<string, unknown>)) collect(x, set);
  }
}

export type Claim = { text: string; evidenceIds: string[] };

export function validateClaims(
  claims: Claim[],
  evidence: EvidenceItem[],
): { ok: Claim[]; rejected: Array<Claim & { reason: string }> } {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const ok: Claim[] = [];
  const rejected: Array<Claim & { reason: string }> = [];
  for (const claim of claims) {
    if (!claim.evidenceIds?.length) {
      rejected.push({ ...claim, reason: "missing evidenceIds" });
      continue;
    }
    const cited = claim.evidenceIds
      .map((id) => byId.get(id))
      .filter((e): e is EvidenceItem => !!e);
    if (cited.length !== claim.evidenceIds.length) {
      rejected.push({ ...claim, reason: "unknown evidence id" });
      continue;
    }
    const pool = evidenceNumberPool(cited);
    const nums = extractNumbers(claim.text);
    const orphan = nums.filter((n) => !pool.has(n));
    if (orphan.length) {
      rejected.push({ ...claim, reason: `uncited numbers: ${orphan.join(", ")}` });
      continue;
    }
    ok.push(claim);
  }
  return { ok, rejected };
}
