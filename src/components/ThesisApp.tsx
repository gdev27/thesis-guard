"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { AnalysisResult, JournalEntry, RuleSeverity } from "@/lib/types";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false },
);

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

export function ThesisApp() {
  const { publicKey } = useWallet();
  const [form, setForm] = useState(empty);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshJournal = () => {
    fetch("/api/journal")
      .then((response) => response.json())
      .then((data: { entries?: JournalEntry[] }) => setJournal(data.entries ?? []))
      .catch(() => undefined);
  };

  useEffect(() => {
    refreshJournal();
  }, []);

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
      refreshJournal();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Analysis failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-4 py-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section>
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-[11px] tracking-[0.28em] text-[var(--amber)] uppercase">
              Research desk
            </p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight">ThesisGuard</h1>
            <p className="mt-3 max-w-md text-sm leading-6 text-[var(--muted)]">
              You write the thesis. The packet, the size, and the rules are computed first. A model
              may only attack that packet, and a number it cannot cite is discarded.
            </p>
          </div>
          <WalletMultiButton />
        </header>

        <form
          className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void analyze();
          }}
        >
          <Field label="Asset" hint="SOL or mint" value={form.asset} onChange={set("asset")} />
          <div className="flex gap-2">
            {(["long", "short"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setForm((current) => ({ ...current, side }))}
                className={`rounded-full px-4 py-2 font-mono text-xs tracking-widest uppercase ${
                  form.side === side
                    ? "bg-[var(--amber)] text-[#1a1408]"
                    : "border border-[var(--line)] text-[var(--muted)]"
                }`}
              >
                {side}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entry" value={form.entry} onChange={set("entry")} numeric />
            <Field label="Invalidation" value={form.invalidation} onChange={set("invalidation")} numeric />
            <Field label="Target" hint="optional" value={form.target} onChange={set("target")} numeric />
            <Field label="Equity" hint="USD" value={form.equity} onChange={set("equity")} numeric />
            <Field label="Risk %" value={form.riskPercent} onChange={set("riskPercent")} numeric />
          </div>
          <label className="block font-mono text-[11px] tracking-wider text-[var(--muted)] uppercase">
            Thesis
            <textarea
              required
              minLength={8}
              rows={4}
              value={form.thesis}
              onChange={(event) => set("thesis")(event.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--line)] bg-[#0c1017] px-3 py-2 font-sans text-sm normal-case tracking-normal text-[var(--foreground)]"
              placeholder="The claim you want stress-tested. The model does not write this."
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[var(--cyan)] py-3 font-mono text-xs tracking-[0.16em] text-[#08211c] uppercase disabled:opacity-60"
          >
            {loading ? "Building packet" : "Run guard"}
          </button>
          {publicKey && (
            <p className="font-mono text-[11px] text-[var(--muted)]">
              Wallet {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)} is included
              in the packet.
            </p>
          )}
          {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        </form>
      </section>

      <section className="space-y-4">
        {result && (
          <>
            <Panel title="Rules">
              <ul className="space-y-3">
                {result.rules.map((rule) => (
                  <li key={rule.id} className="border-b border-[var(--line)] pb-3 last:border-0">
                    <div className="flex items-center gap-2">
                      <Severity severity={rule.severity} />
                      <p className="text-sm">{rule.title}</p>
                    </div>
                    <p className="mt-1 font-mono text-xs leading-5 text-[var(--muted)]">{rule.detail}</p>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Sizing">
              <p className="mb-3 font-mono text-[11px] leading-5 text-[var(--muted)]">
                notional = equity × riskPct / (|entry − invalidation| / entry)
              </p>
              <dl className="grid grid-cols-2 gap-3 font-mono text-sm">
                <Stat label="Notional" value={money(result.sizing.notional)} />
                <Stat label="Risk" value={money(result.sizing.riskUsd)} />
                <Stat label="Stop" value={`${trim(result.sizing.stopPercent)}%`} />
                <Stat
                  label="Reward / risk"
                  value={result.sizing.rewardRisk == null ? "—" : trim(result.sizing.rewardRisk)}
                />
                <Stat
                  label="Funding drag 24h"
                  value={
                    result.sizing.fundingDrag24hUsd == null
                      ? "—"
                      : money(result.sizing.fundingDrag24hUsd)
                  }
                />
                <Stat
                  label="Jupiter impact"
                  value={result.sizing.jupiter ? money(result.sizing.jupiter.impactUsd) : "—"}
                />
              </dl>
            </Panel>
            <Panel title={`Adversarial memo · ${result.memo.status}`}>
              <Memo result={result} />
            </Panel>
            <Panel title="Evidence">
              {result.evidence.gaps.length > 0 && (
                <ul className="mb-3 space-y-1 font-mono text-[11px] text-[var(--warn,#e4b15a)]">
                  {result.evidence.gaps.map((gap) => (
                    <li key={`${gap.source}:${gap.error}`}>
                      {gap.source}: {gap.error}
                    </li>
                  ))}
                </ul>
              )}
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-left text-xs">
                  <tbody>
                    {result.evidence.items.map((item) => (
                      <tr key={item.id} className="border-t border-[var(--line)] align-top">
                        <td className="py-1.5 pr-3 font-mono text-[var(--cyan)]">{item.id}</td>
                        <td className="py-1.5 text-[var(--muted)]">{item.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </>
        )}

        <Panel title="Journal">
          {journal.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No saved theses yet.</p>
          ) : (
            <ul className="max-h-64 space-y-3 overflow-auto">
              {journal.map((entry) => (
                <li key={entry.id} className="border-b border-[var(--line)] pb-3 last:border-0">
                  <p className="font-mono text-xs text-[var(--foreground)]">
                    {entry.symbol} {entry.side} · {money(entry.notional)} · {entry.memoStatus}
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted)]">{entry.thesis}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>
    </main>
  );
}

function Memo({ result }: { result: AnalysisResult }) {
  if (result.memo.status === "accepted" && result.memo.memo) {
    return (
      <div className="space-y-3">
        <p className="text-sm leading-6">{result.memo.memo.summary}</p>
        <ul className="space-y-2">
          {result.memo.memo.claims.map((claim) => (
            <li key={claim.id} className="rounded-xl bg-[#0c1017] p-3 text-sm">
              {claim.text}
              <p className="mt-2 font-mono text-[11px] text-[var(--cyan)]">
                {claim.citations.join(" · ") || "no citation"}
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const copy =
    result.memo.status === "skipped"
      ? "No LLM_API_KEY. Rules, sizing, and the journal still ran."
      : result.memo.status === "rejected"
        ? "Memo withheld. The citation check failed closed after one retry."
        : "Memo unavailable. The model call failed closed.";
  return (
    <div>
      <p className="text-sm text-[var(--muted)]">{copy}</p>
      {result.memo.errors.length > 0 && (
        <ul className="mt-2 space-y-1 font-mono text-[11px] text-[var(--danger)]">
          {result.memo.errors.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Severity({ severity }: { severity: RuleSeverity }) {
  const color =
    severity === "block" ? "var(--danger)" : severity === "warn" ? "var(--amber)" : "var(--ok)";
  return (
    <span className="font-mono text-[10px] tracking-widest uppercase" style={{ color }}>
      {severity}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] tracking-widest text-[var(--muted)] uppercase">{label}</dt>
      <dd className="mt-1 text-[var(--foreground)]">{value}</dd>
    </div>
  );
}

function Field({
  label,
  hint,
  value,
  onChange,
  numeric,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  numeric?: boolean;
}) {
  return (
    <label className="block font-mono text-[11px] tracking-wider text-[var(--muted)] uppercase">
      {label}
      {hint ? <span className="normal-case tracking-normal"> · {hint}</span> : null}
      <input
        required={label !== "Target"}
        inputMode={numeric ? "decimal" : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border border-[var(--line)] bg-[#0c1017] px-3 py-2 font-sans text-sm normal-case tracking-normal text-[var(--foreground)]"
      />
    </label>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[var(--line)] bg-[var(--paper)] p-4">
      <h2 className="mb-3 font-mono text-[11px] tracking-[0.2em] text-[var(--amber)] uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

function money(value: number): string {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
}

function trim(value: number): string {
  return String(Math.round(value * 100) / 100);
}
