"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { mergeJournals, readLocalJournal, writeLocalJournal } from "@/lib/browser-journal";
import { fingerprintOf, stageReduce, toJournalEntry, type StagedReduce } from "@/lib/watch";
import type {
  AnalysisResult,
  EvidencePacket,
  ExplainedRule,
  JournalEntry,
  RuleSeverity,
  SizingResult,
  TradeOutcome,
  VerdictLevel,
  WalletBook,
} from "@/lib/types";
import { TRADE_OUTCOMES } from "@/lib/types";
import { formatUsd, groupEvidence } from "@/lib/verdict";
import { WalletSheet } from "./WalletSheet";

type FormState = {
  asset: string;
  side: "long" | "short";
  entry: string;
  invalidation: string;
  target: string;
  equity: string;
  riskPercent: string;
  thesis: string;
};

const empty: FormState = {
  asset: "SOL",
  side: "long",
  entry: "",
  invalidation: "",
  target: "",
  equity: "",
  riskPercent: "1",
  thesis: "",
};

const solExample: FormState = {
  asset: "SOL",
  side: "long",
  entry: "100",
  invalidation: "95",
  target: "110",
  equity: "10000",
  riskPercent: "1",
  thesis: "Spot holds the reclaim and funding stays cheap.",
};

const mintExample: FormState = {
  asset: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  side: "long",
  entry: "0.00001",
  invalidation: "0.000008",
  target: "0.000015",
  equity: "10000",
  riskPercent: "6",
  thesis: "BONK holders are spread out and the pool can hold this size.",
};

const crossedExample: FormState = {
  asset: "SOL",
  side: "long",
  entry: "500",
  invalidation: "400",
  target: "600",
  equity: "10000",
  riskPercent: "1",
  thesis: "Spot is still above the stop, so the long is intact.",
};

function formReady(form: FormState): boolean {
  const entry = Number(form.entry);
  const invalidation = Number(form.invalidation);
  const equity = Number(form.equity);
  const risk = Number(form.riskPercent);
  return (
    form.asset.trim().length > 0 &&
    Number.isFinite(entry) &&
    entry > 0 &&
    Number.isFinite(invalidation) &&
    invalidation > 0 &&
    invalidation !== entry &&
    Number.isFinite(equity) &&
    equity > 0 &&
    Number.isFinite(risk) &&
    risk > 0 &&
    risk <= 100 &&
    form.thesis.trim().length >= 8
  );
}

const OUTCOME_LABEL: Record<TradeOutcome, string> = {
  open: "Open",
  stopped: "Stopped",
  target: "Target",
  passed: "Passed",
};

export function ThesisApp() {
  const { publicKey, connecting, signTransaction } = useWallet();
  const [form, setForm] = useState(empty);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [journalError, setJournalError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [watchingId, setWatchingId] = useState<string | null>(null);
  const [watchNote, setWatchNote] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [stage, setStage] = useState<StagedReduce | null>(null);
  const [signedNote, setSignedNote] = useState<string | null>(null);
  const [citeId, setCiteId] = useState<string | null>(null);
  const watchAbort = useRef<AbortController | null>(null);
  const resultRef = useRef<AnalysisResult | null>(null);
  resultRef.current = result;

  const remember = useCallback((entry: JournalEntry) => {
    setJournal((current) => {
      const next = [entry, ...current.filter((row) => row.id !== entry.id)];
      writeLocalJournal(next);
      return next;
    });
    void fetch("/api/journal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entry }),
    }).catch(() => undefined);
  }, []);

  const refreshJournal = useCallback(() => {
    const local = readLocalJournal();
    if (local.length) setJournal(local);
    fetch("/api/journal")
      .then(async (response) => {
        const data = (await response.json()) as { entries?: JournalEntry[]; error?: string };
        if (!response.ok) throw new Error(data.error ?? "The journal could not be read.");
        const merged = mergeJournals(readLocalJournal(), data.entries ?? []);
        writeLocalJournal(merged);
        setJournal(merged);
        setJournalError(null);
      })
      .catch((caught: unknown) => {
        if (local.length === 0) {
          setJournalError(caught instanceof Error ? caught.message : "The journal could not be read.");
        }
      });
  }, []);

  useEffect(() => {
    refreshJournal();
  }, [refreshJournal]);

  const set = (key: keyof FormState) => (value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const analyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          asset: form.asset,
          side: form.side,
          entry: Number(form.entry),
          invalidation: Number(form.invalidation),
          target: form.target.trim() ? Number(form.target) : null,
          equity: Number(form.equity),
          riskPercent: Number(form.riskPercent),
          thesis: form.thesis,
          wallet: publicKey?.toBase58() ?? null,
        }),
      });
      const json = (await response.json()) as AnalysisResult & { error?: string };
      if (!response.ok) throw new Error(json.error ?? "Analysis failed");
      setResult(json);
      setSelectedId(json.journalId);
      setEvidenceOpen(false);
      setWatchNote(null);
      setStage(stageReduce(json));
      setSignedNote(null);
      remember(toJournalEntry(json));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Analysis failed");
    } finally {
      setLoading(false);
    }
  };

  const setOutcome = async (id: string, outcome: TradeOutcome) => {
    setActionError(null);
    const response = await fetch("/api/journal", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, outcome }),
    });
    const json = (await response.json()) as { entry?: JournalEntry; error?: string };
    const saved = json.entry;
    if (!response.ok || !saved) {
      setActionError(json.error ?? "Could not update the journal.");
      return;
    }
    setJournal((current) => {
      const next = current.map((entry) => (entry.id === saved.id ? saved : entry));
      writeLocalJournal(next);
      return next;
    });
  };

  const removeEntry = async (id: string) => {
    setActionError(null);
    const response = await fetch(`/api/journal?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    const json = (await response.json()) as { error?: string };
    if (!response.ok) {
      setActionError(json.error ?? "Could not delete the journal entry.");
      return;
    }
    setJournal((current) => {
      const next = current.filter((entry) => entry.id !== id);
      writeLocalJournal(next);
      return next;
    });
    if (selectedId === id) setSelectedId(null);
    if (result?.journalId === id) setResult(null);
    if (watchingId === id) setWatchingId(null);
  };

  const checkWatch = useCallback(async () => {
    const current = resultRef.current;
    if (!current) return;
    watchAbort.current?.abort();
    const controller = new AbortController();
    watchAbort.current = controller;
    setChecking(true);
    try {
      const response = await fetch("/api/watch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ ...current.thesis, fingerprint: fingerprintOf(current) }),
      });
      const json = (await response.json()) as {
        unchanged?: boolean;
        note?: string;
        result?: AnalysisResult;
        stage?: StagedReduce | null;
        error?: string;
      };
      if (!response.ok || !json.result) throw new Error(json.error ?? "Watch failed");
      setWatchNote(json.note ?? null);
      if (json.unchanged) {
        setStage(null);
        return;
      }
      const entry = toJournalEntry(json.result);
      entry.parentId = current.journalId;
      entry.previousVerdict = current.desk.level;
      entry.decisionNote = json.note ?? null;
      if (json.note) entry.verdictReason = json.note;
      remember(entry);
      setResult(json.result);
      setSelectedId(json.result.journalId);
      setStage(json.stage ?? null);
      setSignedNote(null);
      setWatchingId(json.result.journalId);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setWatchNote(caught instanceof Error ? caught.message : "Watch failed");
    } finally {
      if (watchAbort.current === controller) setChecking(false);
    }
  }, [remember]);

  useEffect(() => {
    watchAbort.current?.abort();
    setWatchingId(null);
    setStage(null);
  }, [form.asset]);

  useEffect(() => {
    if (!watchingId || result?.journalId !== watchingId) return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void checkWatch();
    };
    const timer = window.setInterval(tick, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void checkWatch();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [watchingId, result?.journalId, checkWatch]);

  async function signReduce() {
    if (!stage) return;
    if (!publicKey || !signTransaction) {
      setSignedNote("Connect a wallet to sign the reduce. It will not be sent.");
      return;
    }
    setSignedNote(null);
    try {
      const response = await fetch("/api/reduce", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...stage, taker: publicKey.toBase58() }),
      });
      const json = (await response.json()) as { transaction?: string; error?: string };
      if (!response.ok || !json.transaction) throw new Error(json.error ?? "No transaction to sign");
      const bytes = Uint8Array.from(atob(json.transaction), (char) => char.charCodeAt(0));
      await signTransaction(VersionedTransaction.deserialize(bytes));
      setSignedNote("Signed. This reduce was not sent.");
    } catch (caught) {
      setSignedNote(caught instanceof Error ? caught.message : "Signing failed");
    }
  }

  function openCitation(id: string) {
    setEvidenceOpen(true);
    setCiteId(id);
  }

  useEffect(() => {
    if (!citeId || !evidenceOpen) return;
    const node = document.getElementById(`ev-${citeId}`);
    node?.scrollIntoView({ block: "center" });
  }, [citeId, evidenceOpen, result?.journalId]);

  const closeWallet = useCallback(() => setWalletOpen(false), []);
  const selected = journal.find((entry) => entry.id === selectedId) ?? null;
  const viewingSaved = Boolean(selected && selected.id !== result?.journalId);
  const liveEntry = journal.find((entry) => entry.id === result?.journalId) ?? null;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M3.2 8.4 6.3 11.6 12.8 4.4" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <h1>ThesisGuard</h1>
              <p>Size the trade. Check it against the market.</p>
            </div>
          </div>
          <button type="button" className="wallet-btn" onClick={() => setWalletOpen(true)}>
            <i className={publicKey ? "dot on" : "dot"} />
            {connecting ? "Connecting" : publicKey ? shorten(publicKey.toBase58()) : "Connect wallet"}
          </button>
        </div>
      </header>

      <main className="desk">
        <form
          className="panel form-panel panel-pad stack"
          onSubmit={(event) => {
            event.preventDefault();
            void analyze();
          }}
        >
          <div className="panel-head">
            <h2>Position</h2>
            <div className="choice" style={{ marginTop: 0 }}>
              <button type="button" onClick={() => setForm(solExample)}>
                SOL
              </button>
              <button type="button" onClick={() => setForm(crossedExample)}>
                Crossed stop
              </button>
              <button type="button" onClick={() => setForm(mintExample)}>
                BONK
              </button>
            </div>
          </div>

          <Field label="Asset" hint="Ticker or Solana mint." value={form.asset} onChange={set("asset")} />
          <div className="field">
            <span className="label">Side</span>
            <div className="seg" role="group" aria-label="Side">
              {(["long", "short"] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  aria-pressed={form.side === side}
                  onClick={() => setForm((current) => ({ ...current, side }))}
                >
                  {side === "long" ? "Long" : "Short"}
                </button>
              ))}
            </div>
            <span className="hint">Long profits if price rises. Short profits if it falls.</span>
          </div>

          <div className="fields">
            <Field label="Entry" hint="Price you intend to get in." value={form.entry} onChange={set("entry")} numeric />
            <Field label="Invalidation" hint="Price that kills the idea." value={form.invalidation} onChange={set("invalidation")} numeric />
            <Field label="Target" hint="Winning exit. Optional." value={form.target} onChange={set("target")} numeric optional />
            <Field label="Equity" hint="Account size, USD." value={form.equity} onChange={set("equity")} numeric />
            <Field className="span-2" label="Risk %" hint="Percent of the account you can lose at the stop." value={form.riskPercent} onChange={set("riskPercent")} numeric />
          </div>

          <label className="field thesis">
            <span className="label">Thesis</span>
            <textarea
              required
              minLength={8}
              value={form.thesis}
              onChange={(event) => set("thesis")(event.target.value)}
              placeholder="The claim, in a sentence."
            />
            <span className="hint">The model may only attack this claim with numbers from the packet.</span>
          </label>

          <button type="submit" className="btn-primary" disabled={loading || !formReady(form)}>
            {loading ? "Building the packet" : "Run guard"}
          </button>
          {error ? <p className="danger text-sm">{error}</p> : null}
        </form>

        <section aria-live="polite" className="min-w-0">
          {viewingSaved && selected ? (
            <SavedReport
              entry={selected}
              updating={loading}
              actionError={actionError}
              onOutcome={(outcome) => void setOutcome(selected.id, outcome)}
              onDelete={() => void removeEntry(selected.id)}
              onLatest={result ? () => setSelectedId(result.journalId) : undefined}
            />
          ) : result ? (
            <LiveReport
              result={result}
              filed={liveEntry}
              updating={loading || checking}
              evidenceOpen={evidenceOpen}
              onToggleEvidence={() => setEvidenceOpen((open) => !open)}
              actionError={actionError}
              onOutcome={liveEntry ? (outcome) => void setOutcome(liveEntry.id, outcome) : undefined}
              onDelete={liveEntry ? () => void removeEntry(liveEntry.id) : undefined}
              onCite={openCitation}
              watch={{
                on: watchingId === result.journalId,
                note: watchNote,
                busy: checking,
                stage,
                signedNote,
                onLeave: () => {
                  setWatchingId(result.journalId);
                  setWatchNote("Left with the agent. It rechecks this thesis about once a minute while the page is open.");
                },
                onStop: () => {
                  setWatchingId(null);
                  watchAbort.current?.abort();
                  setWatchNote("The agent stopped watching.");
                },
                onCheck: () => void checkWatch(),
                onSign: () => void signReduce(),
              }}
            />
          ) : loading ? (
            <div className="panel empty">
              <p className="kicker">Reading the packet</p>
              <h2>Price, funding, holders, pools, wallet.</h2>
              <p className="lede">CoinGecko supplies the figures. The rules run after the packet is in.</p>
            </div>
          ) : (
            <EmptyState />
          )}
        </section>

        <JournalPanel
          entries={journal}
          error={journalError}
          selectedId={selectedId}
          freshId={result?.journalId ?? null}
          onOpen={(id) => {
            setActionError(null);
            setSelectedId(id);
          }}
        />
      </main>

      {walletOpen ? <WalletSheet onClose={closeWallet} /> : null}
    </>
  );
}

function EmptyState() {
  return (
    <div className="panel empty">
      <p className="kicker">The check</p>
      <h2>Block, Watch, or Clear.</h2>
      <p className="lede">
        The position is sized from the stop and the risk. Market checks score that size. A model, if one runs, can only argue from those numbers.
      </p>
      <div className="status-grid">
        <article className="status-card block">
          <strong>Block</strong>
          <p>A hard check failed. Do not take the trade on these terms.</p>
        </article>
        <article className="status-card watch">
          <strong>Watch</strong>
          <p>The size is valid, but something is costly, thin, or unknown.</p>
        </article>
        <article className="status-card clear">
          <strong>Clear</strong>
          <p>Stop, size, and the market checks are inside policy.</p>
        </article>
      </div>
    </div>
  );
}

function LiveReport({
  result,
  filed,
  updating,
  evidenceOpen,
  onToggleEvidence,
  actionError,
  onOutcome,
  onDelete,
  onCite,
  watch,
}: {
  result: AnalysisResult;
  filed: JournalEntry | null;
  updating: boolean;
  evidenceOpen: boolean;
  onToggleEvidence: () => void;
  actionError: string | null;
  onOutcome?: (outcome: TradeOutcome) => void;
  onDelete?: () => void;
  onCite: (id: string) => void;
  watch: {
    on: boolean;
    note: string | null;
    busy: boolean;
    stage: StagedReduce | null;
    signedNote: string | null;
    onLeave: () => void;
    onStop: () => void;
    onCheck: () => void;
    onSign: () => void;
  };
}) {
  const { desk, sizing, thesis, evidence, memo } = result;
  return (
    <article className="panel report">
      {updating ? <p className="section hint">Updating the packet.</p> : null}
      <header className={`report-head ${desk.level}`}>
        <p className="kicker">Calculated</p>
        <h2 className={`verdict ${levelClass(desk.level)}`}>{verdictLabel(desk.level)}</h2>
        <p className="reason">{desk.reason}</p>
        <p className="hero-num num">
          {formatUsd(sizing.notional)}
          <span>Notional</span>
        </p>
        <p className="hint">{desk.positionSentence}</p>
        <div className="meta">
          <span className="chip">
            {evidence.asset.symbol} · {thesis.side}
          </span>
          <span>{filed ? `Filed ${formatWhen(filed.createdAt)}` : "Filed in the journal"}</span>
        </div>
        <p className="quote">{thesis.thesis}</p>
      </header>
      <div className="watch-bar">
        {watch.on ? (
          <button type="button" className="btn-quiet" onClick={watch.onStop}>
            Stop the agent
          </button>
        ) : (
          <button type="button" className="btn-quiet" onClick={watch.onLeave}>
            Leave this with the agent
          </button>
        )}
        <button type="button" className="btn-quiet" onClick={watch.onCheck} disabled={watch.busy}>
          {watch.busy ? "Checking" : "Check now"}
        </button>
        {watch.note ? <p className="hint">{watch.note}</p> : null}
        {watch.stage ? (
          <div className="stage">
            <p>{watch.stage.summary}</p>
            <p className="hint">{watch.stage.reason}. Data provided by CoinGecko.</p>
            <button type="button" className="btn-quiet" onClick={watch.onSign}>
              Sign the reduce
            </button>
            {watch.signedNote ? <p className="hint">{watch.signedNote}</p> : null}
          </div>
        ) : null}
      </div>
      <Stats sizing={sizing} />
      <div className="section">
        <Checks rules={desk.rules} />
        <YourBook book={desk.wallet} />
        {onOutcome && onDelete && filed ? (
          <OutcomeBar
            key={filed.id}
            outcome={filed.outcome ?? null}
            actionError={actionError}
            onOutcome={onOutcome}
            onDelete={onDelete}
          />
        ) : null}
      </div>
      <section className="memo">
        <p className="kicker">Memo</p>
        <p className="hint">Model, citation-checked. It does not decide the verdict.</p>
        <div className="mt-3">
          <Memo result={result} onCite={onCite} />
        </div>
        {memo.status === "accepted" ? <p className="hint">Each number has to appear in the cited packet row.</p> : null}
      </section>
      <section className="packet">
        <button type="button" className="link" onClick={onToggleEvidence}>
          {evidenceOpen ? "Hide the packet" : "Show the packet"} · {evidence.items.length}
          {evidence.gaps.length > 0 ? ` · ${evidence.gaps.length} not fetched` : ""}
        </button>
        {evidenceOpen ? <Packet evidence={evidence} /> : null}
      </section>
    </article>
  );
}

function SavedReport({
  entry,
  updating,
  actionError,
  onOutcome,
  onDelete,
  onLatest,
}: {
  entry: JournalEntry;
  updating: boolean;
  actionError: string | null;
  onOutcome: (outcome: TradeOutcome) => void;
  onDelete: () => void;
  onLatest?: () => void;
}) {
  const rules = Array.isArray(entry.explainedRules) ? entry.explainedRules : [];
  return (
    <article className="panel report">
      <header className={`report-head ${entry.verdict ?? ""}`}>
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <p className="kicker">Saved run</p>
          {onLatest ? (
            <button type="button" className="link" onClick={onLatest}>
              Latest check
            </button>
          ) : null}
        </div>
        <p className="hint">{formatWhen(entry.createdAt)}</p>
        {updating ? <p className="hint">Updating the packet.</p> : null}
        {entry.verdict ? (
          <>
            <h2 className={`verdict ${levelClass(entry.verdict)}`}>{verdictLabel(entry.verdict)}</h2>
            <p className="reason">{entry.verdictReason}</p>
          </>
        ) : (
          <>
            <h2 className="verdict">Earlier</h2>
            <p className="reason">This run was saved before verdicts were stored. The original titles are below.</p>
          </>
        )}
        <p className="hero-num num">
          {formatUsd(entry.notional)}
          <span>Notional</span>
        </p>
        {entry.positionSentence ? <p className="hint">{entry.positionSentence}</p> : null}
        {entry.decisionNote ? <p className="hint">{entry.decisionNote}</p> : null}
        {entry.previousVerdict ? (
          <p className="hint">Previous verdict: {verdictLabel(entry.previousVerdict)}</p>
        ) : null}
        <div className="meta">
          <span className="chip">
            {entry.symbol} · {entry.side}
          </span>
        </div>
        <p className="quote">{entry.thesis}</p>
      </header>
      <div className="section">
        {rules.length > 0 ? <Checks rules={rules} /> : <LegacyRules entry={entry} />}
        {entry.walletBook ? <YourBook book={entry.walletBook} /> : null}
        <section style={{ marginTop: 16 }}>
          <p className="kicker">Memo</p>
          <p className="memo-copy" style={{ marginTop: 8 }}>
            {entry.memoSummary ?? memoStatusCopy(entry.memoStatus)}
          </p>
        </section>
        <OutcomeBar
          key={entry.id}
          outcome={entry.outcome ?? null}
          actionError={actionError}
          onOutcome={onOutcome}
          onDelete={onDelete}
        />
      </div>
    </article>
  );
}

function LegacyRules({ entry }: { entry: JournalEntry }) {
  if (!entry.rules?.length) return null;
  return (
    <section>
      <h3 className="block-title">Checks on file</h3>
      <ul>
        {entry.rules.map((rule) => (
          <li key={rule.id} className="check">
            <div className="row-title">
              <Severity severity={rule.severity} />
              <span>{lead(rule.title)}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stats({ sizing }: { sizing: SizingResult }) {
  return (
    <dl className="metrics">
      <Stat label="Risk" value={formatUsd(sizing.riskUsd)} title="Lost if the stop hits." />
      <Stat label="Stop" value={`${trim(sizing.stopPercent)}%`} title="Distance from entry to invalidation." />
      <Stat label="Reward / risk" value={sizing.rewardRisk == null ? "—" : trim(sizing.rewardRisk)} title="How many times the stop the target pays." />
      <Stat label="Funding 24h" value={sizing.fundingDrag24hUsd == null ? "—" : formatUsd(sizing.fundingDrag24hUsd)} title="Carry over a day if this side pays." />
      <Stat label="Jupiter" value={sizing.jupiter ? formatUsd(sizing.jupiter.impactUsd) : "—"} title="Estimated cost to get in at this size." />
    </dl>
  );
}

function Checks({ rules }: { rules: ExplainedRule[] }) {
  const attention = rules.filter((rule) => rule.severity !== "pass");
  const clear = rules.filter((rule) => rule.severity === "pass");
  return (
    <div>
      <h3 className="block-title">Needs attention</h3>
      {attention.length === 0 ? (
        <p className="hint">Nothing is blocking or watching.</p>
      ) : (
        <ul>
          {attention.map((rule) => (
            <li key={rule.id} className="check">
              <div className="row-title">
                <Severity severity={rule.severity} />
                <span>{lead(rule.title)}</span>
              </div>
              <p>{rule.detail}</p>
            </li>
          ))}
        </ul>
      )}
      {clear.length > 0 ? (
        <details className="clears">
          <summary>
            {clear.length} clear
          </summary>
          <ul>
            {clear.map((rule) => (
              <li key={rule.id} className="check">
                <div className="row-title">
                  <Severity severity="pass" />
                  <span>{lead(rule.title)}</span>
                </div>
                <p>{rule.detail}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function YourBook({ book }: { book: WalletBook }) {
  return (
    <section className="book">
      <h3 className="block-title">Your book</h3>
      <p>{book.note}</p>
      {book.connected && (book.realizedPnlUsd != null || book.unrealizedPnlUsd != null) ? (
        <dl className="metrics" style={{ marginTop: 10, borderRadius: 10, overflow: "hidden", background: "white" }}>
          <Stat label="Realized" value={book.realizedPnlUsd == null ? "—" : formatUsd(book.realizedPnlUsd)} title="Closed result on this token." />
          <Stat label="Unrealized" value={book.unrealizedPnlUsd == null ? "—" : formatUsd(book.unrealizedPnlUsd)} title="Open result on this token." />
        </dl>
      ) : null}
    </section>
  );
}

function OutcomeBar({
  outcome,
  actionError,
  onOutcome,
  onDelete,
}: {
  outcome: TradeOutcome | null;
  actionError: string | null;
  onOutcome: (outcome: TradeOutcome) => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div style={{ marginTop: 16 }}>
      <p className="block-title">After the check</p>
      <div className="choice" role="group" aria-label="Outcome">
        {TRADE_OUTCOMES.map((item) => (
          <button key={item} type="button" aria-pressed={outcome === item} onClick={() => onOutcome(item)}>
            {OUTCOME_LABEL[item]}
          </button>
        ))}
      </div>
      <div>
        {confirming ? (
          <div className="choice">
            <button type="button" className="text-btn danger" onClick={onDelete}>
              Confirm delete
            </button>
            <button type="button" className="text-btn" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" className="text-btn danger" onClick={() => setConfirming(true)}>
            Delete
          </button>
        )}
      </div>
      {actionError ? <p className="danger hint">{actionError}</p> : null}
    </div>
  );
}

function Packet({ evidence }: { evidence: EvidencePacket }) {
  const groups = groupEvidence(evidence);
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      {evidence.gaps.length > 0 ? (
        <div>
          <h3 className="block-title">Not fetched</h3>
          <ul>
            {evidence.gaps.map((gap) => (
              <li key={`${gap.source}:${gap.error}`} className="hint" style={{ color: "var(--warn)" }}>
                {gap.source}: {readableError(gap.error)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {groups.map((group) => (
        <div key={group.id}>
          <h3 className="block-title">{group.label}</h3>
          <ul>
            {group.items.map((item) => (
              <li key={item.id} id={`ev-${item.id}`} className="check">
                <p className="cite num">{item.id}</p>
                <p>{item.text.replace(/; /g, " · ")}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Memo({ result, onCite }: { result: AnalysisResult; onCite: (id: string) => void }) {
  if (result.memo.status === "accepted" && result.memo.memo) {
    return (
      <div>
        <p className="memo-copy">{result.memo.memo.summary}</p>
        <ul>
          {result.memo.memo.claims.map((claim) => (
            <li key={claim.id} className="claim">
              {claim.text}
              <p className="cite num">
                {claim.citations.length === 0
                  ? "No citation"
                  : claim.citations.map((id) => (
                      <button key={id} type="button" className="cite-btn" onClick={() => onCite(id)}>
                        {id}
                      </button>
                    ))}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div>
      <p className="memo-copy" style={{ color: "var(--muted)" }}>
        {memoStatusCopy(result.memo.status)}
      </p>
      {result.memo.errors.length > 0 ? (
        <ul>
          {result.memo.errors.map((item) => (
            <li key={item} className="hint danger">
              {item}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function memoStatusCopy(status: AnalysisResult["memo"]["status"]): string {
  if (status === "skipped") return "No model key is set. Everything above was calculated. Nothing was written by a model.";
  if (status === "rejected") {
    return "The memo was withheld. The citation check failed after one retry, so the model was not allowed to add numbers that are not in the packet.";
  }
  if (status === "error") return "The model call failed. The calculated checks above still stand.";
  return "Memo unavailable.";
}

function JournalPanel({
  entries,
  error,
  selectedId,
  freshId,
  onOpen,
}: {
  entries: JournalEntry[];
  error: string | null;
  selectedId: string | null;
  freshId: string | null;
  onOpen: (id: string) => void;
}) {
  const counts = entries.reduce(
    (total, entry) => {
      if (entry.verdict === "block") total.block += 1;
      else if (entry.verdict === "watch") total.watch += 1;
      else if (entry.verdict === "clear") total.clear += 1;
      return total;
    },
    { block: 0, watch: 0, clear: 0 },
  );
  const counted = counts.block + counts.watch + counts.clear;
  return (
    <aside className="panel journal panel-pad">
      <div className="panel-head">
        <h2>Journal</h2>
        {counted > 0 ? (
          <p className="hint" style={{ marginTop: 0 }}>
            {counts.block} block · {counts.watch} watch · {counts.clear} clear
          </p>
        ) : null}
      </div>
      {error ? <p className="danger hint">{error}</p> : null}
      {entries.length === 0 && !error ? (
        <p className="hint">A finished check is filed here.</p>
      ) : (
        <ul className="stack" style={{ gap: 4 }}>
          {entries.map((entry) => {
            const open = entry.id === selectedId;
            return (
              <li key={entry.id}>
                <button type="button" onClick={() => onOpen(entry.id)} className={open ? "j-item on" : "j-item"}>
                  <span className="j-top">
                    <span>
                      {entry.symbol} {entry.side}
                    </span>
                    <VerdictMark level={entry.verdict} fresh={entry.id === freshId} />
                  </span>
                  <span className="j-reason">{entry.verdictReason ?? entry.thesis.split("\n")[0]}</span>
                  <span className="j-meta num">
                    {formatWhen(entry.createdAt)}
                    {entry.outcome ? ` · ${OUTCOME_LABEL[entry.outcome]}` : ""}
                    {" · "}
                    {formatUsd(entry.notional)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function VerdictMark({ level, fresh }: { level?: VerdictLevel; fresh: boolean }) {
  if (!level) return <span className="pill earlier">Earlier</span>;
  return (
    <span className={`pill ${level}`}>
      {verdictLabel(level)}
      {fresh ? " · new" : ""}
    </span>
  );
}

function Severity({ severity }: { severity: RuleSeverity }) {
  const label = severity === "block" ? "Block" : severity === "warn" ? "Watch" : "Clear";
  const tone = severity === "pass" ? "clear" : severity === "block" ? "block" : "watch";
  return <span className={`pill ${tone}`}>{label}</span>;
}

function Stat({ label, value, title }: { label: string; value: string; title: string }) {
  return (
    <div className="metric" title={title}>
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

function Field({
  label,
  hint,
  value,
  onChange,
  numeric,
  optional,
  className,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
  optional?: boolean;
  className?: string;
}) {
  return (
    <label className={`field ${className ?? ""}`}>
      <span className="label">{label}</span>
      <input
        required={!optional}
        inputMode={numeric ? "decimal" : undefined}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="hint">{hint}</span>
    </label>
  );
}

function lead(title: string): string {
  return title ? title.charAt(0).toUpperCase() + title.slice(1) : title;
}

function verdictLabel(level: VerdictLevel): string {
  if (level === "block") return "Block";
  if (level === "watch") return "Watch";
  return "Clear";
}

function levelClass(level: VerdictLevel): string {
  if (level === "block") return "text-[var(--danger)]";
  if (level === "watch") return "text-[var(--warn)]";
  return "text-[var(--ok)]";
}

function shorten(address: string): string {
  if (address.length <= 10) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function trim(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function readableError(message: string) {
  const match = message.match(/"error_message"\s*:\s*"([^"]+)"/);
  if (!match) return message;
  const prefix = message.split(":")[0]?.trim();
  return prefix ? `${prefix}: ${match[1]}` : match[1];
}
