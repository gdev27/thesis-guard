export type Side = "long" | "short";

export type ThesisInput = {
  asset: string;
  side: Side;
  entry: number;
  invalidation: number;
  target: number | null;
  equity: number;
  /** Fraction of equity at risk. 0.01 means 1%. */
  riskPct: number;
  /** The percent the form collected. 1 means 1%. */
  riskPercent: number;
  thesis: string;
  wallet: string | null;
};

export type EvidenceItem = {
  id: string;
  source: string;
  label: string;
  value: number | string | boolean | null;
  text: string;
};

export type EvidenceGap = {
  source: string;
  error: string;
};

export type ResolvedAsset = {
  input: string;
  mint: string;
  coinId: string | null;
  symbol: string;
  decimals: number | null;
};

export type EvidencePacket = {
  generatedAt: string;
  asset: ResolvedAsset;
  items: EvidenceItem[];
  gaps: EvidenceGap[];
};

export type SizingResult = {
  notional: number;
  riskUsd: number;
  stopFrac: number;
  stopPercent: number;
  rewardRisk: number | null;
  fundingRate: number | null;
  fundingPayer: "long" | "short" | "none" | null;
  fundingDragPerIntervalUsd: number | null;
  fundingDrag24hUsd: number | null;
  jupiter: {
    priceImpactPctPoints: number | null;
    priceImpactRatio: number;
    impactUsd: number;
    inAmount: string;
    outAmount: string;
    inputMint: string;
    outputMint: string;
  } | null;
};

export type RuleSeverity = "pass" | "warn" | "block";

export type VerdictLevel = "block" | "watch" | "clear";

export const TRADE_OUTCOMES = ["open", "stopped", "target", "passed"] as const;

export type TradeOutcome = (typeof TRADE_OUTCOMES)[number];

export type ExplainedRule = {
  id: string;
  severity: RuleSeverity;
  title: string;
  detail: string;
};

export type WalletBook = {
  connected: boolean;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  note: string;
};

export type Desk = {
  level: VerdictLevel;
  reason: string;
  positionSentence: string;
  rules: ExplainedRule[];
  wallet: WalletBook;
};

export type RuleFinding = {
  id: string;
  severity: RuleSeverity;
  title: string;
  detail: string;
  citations: string[];
};

export type MemoClaim = {
  id: string;
  text: string;
  citations: string[];
};

export type AdversarialMemo = {
  summary: string;
  claims: MemoClaim[];
};

export type MemoOutcome =
  | { status: "skipped"; reason: string; memo: null; errors: string[]; attempts: 0 }
  | { status: "accepted"; memo: AdversarialMemo; errors: string[]; attempts: number }
  | { status: "rejected"; memo: null; errors: string[]; attempts: number }
  | { status: "error"; memo: null; errors: string[]; attempts: number };

export type WatchFingerprint = {
  verdict: VerdictLevel;
  blockIds: string[];
  spot: string | null;
};

export type JournalEntry = {
  id: string;
  createdAt: string;
  asset: string;
  symbol: string;
  side: Side;
  entry: number;
  invalidation: number;
  target: number | null;
  equity: number;
  riskPercent: number;
  thesis: string;
  wallet: string | null;
  notional: number;
  fundingDrag24hUsd: number | null;
  jupiterImpactUsd: number | null;
  rules: { id: string; severity: RuleSeverity; title: string }[];
  memoStatus: MemoOutcome["status"];
  memoSummary: string | null;
  /** Present on checks filed after the decision desk. Older rows omit these. */
  verdict?: VerdictLevel;
  verdictReason?: string;
  positionSentence?: string;
  explainedRules?: ExplainedRule[];
  walletBook?: WalletBook;
  outcome?: TradeOutcome | null;
  parentId?: string | null;
  previousVerdict?: VerdictLevel | null;
  fingerprint?: WatchFingerprint;
  decisionNote?: string | null;
};

export type AnalysisResult = {
  thesis: ThesisInput;
  evidence: EvidencePacket;
  sizing: SizingResult;
  rules: RuleFinding[];
  memo: MemoOutcome;
  journalId: string;
  desk: Desk;
};
