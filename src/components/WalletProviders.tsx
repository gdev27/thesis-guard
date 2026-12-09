"use client";

import type { WalletError } from "@solana/wallet-adapter-base";
import { WalletAdapterNetwork } from "@solana/wallet-adapter-base";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import { clusterApiUrl } from "@solana/web3.js";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

type WalletNotice = {
  error: string | null;
  beginConnect: () => void;
  clearError: () => void;
};

const WalletNoticeContext = createContext<WalletNotice>({
  error: null,
  beginConnect: () => undefined,
  clearError: () => undefined,
});

export function useWalletNotice(): WalletNotice {
  return useContext(WalletNoticeContext);
}

export function WalletProviders({ children }: { children: ReactNode }) {
  const endpoint = useMemo(
    () => process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? clusterApiUrl(WalletAdapterNetwork.Mainnet),
    [],
  );
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);
  const [error, setError] = useState<string | null>(null);
  const expecting = useRef(false);
  const beginConnect = useCallback(() => {
    expecting.current = true;
    setError(null);
  }, []);
  const clearError = useCallback(() => setError(null), []);
  const onError = useCallback((caught: WalletError) => {
    if (!expecting.current) return;
    expecting.current = false;
    setError(caught.message || "The wallet did not connect.");
  }, []);
  const notice = useMemo(
    () => ({ error, beginConnect, clearError }),
    [error, beginConnect, clearError],
  );

  return (
    <WalletNoticeContext.Provider value={notice}>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={wallets} autoConnect onError={onError}>
          {children}
        </WalletProvider>
      </ConnectionProvider>
    </WalletNoticeContext.Provider>
  );
}
