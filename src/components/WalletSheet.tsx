"use client";

import { WalletReadyState, type WalletName } from "@solana/wallet-adapter-base";
import { useWallet, type Wallet } from "@solana/wallet-adapter-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWalletNotice } from "./WalletProviders";

const CHOICES = ["Phantom", "Solflare"] as const;

function pick(wallets: Wallet[], name: string): Wallet | undefined {
  const matches = wallets.filter((wallet) => wallet.adapter.name === name);
  return (
    matches.find((wallet) => wallet.readyState === WalletReadyState.Installed) ??
    matches.find((wallet) => wallet.readyState === WalletReadyState.Loadable) ??
    matches[0]
  );
}

function readyLabel(wallet: Wallet | undefined): { label: string; canConnect: boolean } {
  if (!wallet) return { label: "Not available in this browser", canConnect: false };
  if (wallet.readyState === WalletReadyState.Installed || wallet.readyState === WalletReadyState.Loadable) {
    return { label: "Connect", canConnect: true };
  }
  if (wallet.readyState === WalletReadyState.NotDetected) return { label: "Not installed", canConnect: false };
  return { label: "Not available in this browser", canConnect: false };
}

export function WalletSheet({ onClose }: { onClose: () => void }) {
  const { wallets, select, disconnect, connected, connecting, publicKey } = useWallet();
  const { error, beginConnect, clearError } = useWalletNotice();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pendingName, setPendingName] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const connectedRef = useRef(connected);
  useEffect(() => {
    const becameConnected = connected && !connectedRef.current;
    connectedRef.current = connected;
    if (pendingName && becameConnected) onClose();
  }, [connected, pendingName, onClose]);

  const choose = (name: WalletName) => {
    beginConnect();
    setPendingName(name);
    select(name);
  };

  const showList = !connected || changing;
  const address = publicKey?.toBase58() ?? "";

  return createPortal(
    <div className="sheet-back">
      <button type="button" aria-label="Close" className="absolute inset-0" onClick={onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="sheet">
        <div className="panel-head">
          <h2 id={titleId}>{connected && !changing ? "Wallet" : "Connect a wallet"}</h2>
          <button type="button" className="sheet-close" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="hint" style={{ marginTop: 0 }}>
          {connected && !changing
            ? "This address is included on the next check. Disconnect to leave PnL off."
            : "Optional. Phantom or Solflare adds public PnL and recent trades for this token. A reduce is signed here and is not sent."}
        </p>

        {connected && !changing ? (
          <div className="stack" style={{ marginTop: 16 }}>
            <p className="num" style={{ fontSize: 13, wordBreak: "break-all" }}>
              {address}
            </p>
            <div className="choice">
              <button
                type="button"
                onClick={() => {
                  void disconnect();
                }}
              >
                Disconnect
              </button>
              <button
                type="button"
                onClick={() => {
                  clearError();
                  setChanging(true);
                }}
              >
                Use a different wallet
              </button>
            </div>
          </div>
        ) : null}

        {showList ? (
          <ul className="stack" style={{ marginTop: 16 }}>
            {CHOICES.map((name) => {
              const wallet = pick(wallets, name);
              const ready = readyLabel(wallet);
              return (
                <li key={name}>
                  <button
                    type="button"
                    disabled={!ready.canConnect || connecting}
                    onClick={() => {
                      if (wallet && ready.canConnect) choose(wallet.adapter.name);
                    }}
                    className="wallet-row"
                  >
                    {wallet?.adapter.icon ? (
                      // Wallet icons are data URLs supplied by the adapter.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={wallet.adapter.icon} alt="" width={28} height={28} />
                    ) : (
                      <span className="wallet-fallback" />
                    )}
                    <span>{name}</span>
                    <span className="wallet-status">{connecting && pendingName === name ? "Connecting" : ready.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {pendingName && connecting ? <p className="hint">Waiting for the wallet.</p> : null}
        {error ? <p className="hint danger">{error}</p> : null}
      </div>
    </div>,
    document.body,
  );
}
