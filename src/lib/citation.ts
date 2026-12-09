import { extractNumbers, sameNumber } from "./numbers";
import type { AdversarialMemo, EvidencePacket, MemoClaim } from "./types";

export type CitationCheck = { ok: boolean; errors: string[] };

function numbersIn(text: string): number[] {
  return extractNumbers(text).map((token) => token.value);
}

function citedItems(claim: MemoClaim, packet: EvidencePacket) {
  const missing: string[] = [];
  const items = [];
  for (const id of claim.citations) {
    const item = packet.items.find((row) => row.id === id);
    if (!item) missing.push(id);
    else items.push(item);
  }
  return { missing, items };
}

function uncovered(text: string, allowed: number[]): number[] {
  const bad: number[] = [];
  for (const value of numbersIn(text)) {
    if (!allowed.some((candidate) => sameNumber(value, candidate))) bad.push(value);
  }
  return bad;
}

/**
 * Every number in a claim must appear in the evidence items that claim cites.
 * A number that exists elsewhere in the packet does not count.
 * The summary may only repeat numbers from evidence those claims cited.
 */
export function checkCitations(memo: AdversarialMemo, packet: EvidencePacket): CitationCheck {
  const errors: string[] = [];
  const allowedForSummary: number[] = [];

  if (!memo.summary.trim()) {
    errors.push("Summary is empty");
  }

  memo.claims.forEach((claim, index) => {
    const label = claim.id || `claim ${index + 1}`;
    const { missing, items } = citedItems(claim, packet);
    if (missing.length) {
      errors.push(`${label} cites unknown evidence: ${missing.join(", ")}`);
    }
    const allowed = items.flatMap((item) => numbersIn(item.text));
    const claimNumbers = numbersIn(claim.text);
    if (claimNumbers.length && claim.citations.length === 0) {
      errors.push(`${label} uses numbers without citations`);
    }
    const bad = uncovered(claim.text, allowed);
    if (bad.length) {
      errors.push(
        `${label} numbers not in cited evidence: ${bad.join(", ")} (cited ${claim.citations.join(", ") || "nothing"})`,
      );
    }
    allowedForSummary.push(...allowed);
  });

  const summaryBad = uncovered(memo.summary, allowedForSummary);
  if (numbersIn(memo.summary).length && memo.claims.length === 0) {
    errors.push("Summary uses numbers but no claim cites evidence");
  } else if (summaryBad.length) {
    errors.push(`Summary numbers not in cited evidence: ${summaryBad.join(", ")}`);
  }

  return { ok: errors.length === 0, errors };
}
