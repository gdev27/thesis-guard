"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useEffect, useState } from "react";

type AnalyzeResult = {
  evidence: Array<{ id: string; value: unknown; label?: string }>;
  sizing: Record<string, unknown>;
  counterpoints: string[];
  memo: { claims: Array<{ text: string; evidenceIds: string[] }>; status: string };
  journalId?: string;
  fundingDragVsOneR_24h?: number | null;
  error?: string;
};

export function ThesisApp() {
  const { publicKey } = useWallet();
  const [asset, setAsset] = useState("solana");
  const [direction, setDirection] = useState<"long" | "short">("long");
  const [entry, setEntry] = useState("180");
  const [invalidation, setInvalidation] = useState("174");
  const [target, setTarget] = useState("195");
  const [equity, setEquity] = useState("10000");
  const [riskPct, setRiskPct] = useState("1.5");
  const [thesis, setThesis] = useState("4H range reclaim");
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [journal, setJournal] = useState<unknown[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshJournal = () => {
    fetch("/api/journal")
      .then((r) => r.json())
      .then((d) => setJournal(d.entries ?? []))
      .catch(() => undefined);
  };

  useEffect(() => {
    refreshJournal();
  }, []);

  const analyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          asset,
          coinId: asset === "solana" || asset === "SOL" ? "solana" : undefined,
          mint: asset.length > 20 ? asset : undefined,
          direction,
          entry: Number(entry),
          invalidation: Number(invalidation),
          target: target ? Number(target) : null,
          equity: Number(equity),
          riskPct: Number(riskPct),
          thesis,
          wallet: publicKey?.toBase58() ?? null,
          save: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "unavailable");
      setResult(json);
      refreshJournal();
    } catch (e) {
      setError(e instanceof Error ? e.message : "unavailable");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-8 lg:grid-cols-[0.9fr_1.1fr]">
      <section className="space-y-4">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-400">
              AI Agents · Devil&apos;s advocate
            </p>
            <h1 className="mt-2 text-3xl font-semibold text-white">ThesisGuard</h1>
            <p className="mt-2 text-sm text-zinc-400">
              You write the TA. We stress-test it with CoinGecko data and journal the outcome.
            </p>
          </div>
          <WalletMultiButton />
        </header>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
          <Field label="Asset (solana or mint)" value={asset} onChange={setAsset} />
          <div className="flex gap-2">
            {(["long", "short"] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDirection(d)}
                className={`rounded-lg px-3 py-2 text-sm capitalize ${
                  direction === d ? "bg-violet-400 text-black" : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entry" value={entry} onChange={setEntry} />
            <Field label="Invalidation" value={invalidation} onChange={setInvalidation} />
            <Field label="Target (optional)" value={target} onChange={setTarget} />
            <Field label="Equity USD" value={equity} onChange={setEquity} />
            <Field label="Risk %" value={riskPct} onChange={setRiskPct} />
          </div>
          <label className="block text-xs text-zinc-500">
            Thesis
            <textarea
              className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              rows={3}
              value={thesis}
              onChange={(e) => setThesis(e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={() => void analyze()}
            className="w-full rounded-xl bg-violet-400 py-3 text-sm font-semibold text-black"
          >
            {loading ? "Gathering evidence…" : "Stress-test thesis"}
          </button>
          {error && <p className="text-sm text-amber-400">{error}</p>}
        </div>
      </section>

      <section className="space-y-4">
        {result && (
          <>
            <Panel title="Deterministic sizing">
              <pre className="overflow-auto text-xs text-zinc-400">
                {JSON.stringify(result.sizing, null, 2)}
              </pre>
              <p className="mt-2 text-xs text-zinc-500">
                24h funding drag vs 1R:{" "}
                {result.fundingDragVsOneR_24h != null
                  ? result.fundingDragVsOneR_24h.toFixed(3)
                  : "unavailable"}
              </p>
            </Panel>
            <Panel title="Rule-based counterpoints">
              <ul className="list-disc space-y-2 pl-5 text-sm text-zinc-300">
                {result.counterpoints.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </Panel>
            <Panel title={`Adversarial memo (${result.memo.status})`}>
              {result.memo.claims?.length ? (
                <ul className="space-y-3">
                  {result.memo.claims.map((c) => (
                    <li key={c.text} className="rounded-lg bg-zinc-950/70 p-3 text-sm text-zinc-200">
                      {c.text}
                      <p className="mt-1 text-[11px] text-zinc-500">
                        cites: {c.evidenceIds.join(", ")}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-500">
                  No LLM memo (missing key or failed citation check). Rule-based panel still applies.
                </p>
              )}
            </Panel>
            <Panel title="Evidence packet">
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-zinc-500">
                    <tr>
                      <th className="py-1">id</th>
                      <th>value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.evidence.map((e) => (
                      <tr key={e.id} className="border-t border-zinc-800 align-top">
                        <td className="py-1 pr-2 font-mono text-violet-300">{e.id}</td>
                        <td className="text-zinc-400">
                          {typeof e.value === "string"
                            ? e.value.slice(0, 160)
                            : JSON.stringify(e.value)?.slice(0, 160)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </>
        )}

        <Panel title="Trade journal">
          <pre className="max-h-48 overflow-auto text-xs text-zinc-500">
            {JSON.stringify(journal, null, 2)}
          </pre>
        </Panel>

        <footer className="text-center text-xs text-zinc-500">
          Data provided by CoinGecko
        </footer>
      </section>
    </main>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-xs text-zinc-500">
      {label}
      <input
        className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
      <h2 className="mb-3 text-sm font-medium text-zinc-300">{title}</h2>
      {children}
    </div>
  );
}
