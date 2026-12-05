import { TOKEN_2022_PROGRAM } from "./scoring.mjs";

export const DEFAULT_SOLANA_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
];

const JUP_QUOTE_URL = "https://lite-api.jup.ag/swap/v1/quote";
const SOL_MINT = "So11111111111111111111111111111111111111112";

async function rpcCall(rpcUrl, method, params) {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "Solana RPC error");
  return data.result;
}

/**
 * Directly inspects an on-chain SPL / Token-2022 mint account via live Solana RPC.
 * Extracts mintAuthority, freezeAuthority, decimals, supply, and Token-2022 extensions.
 */
export async function inspectOnchainMint(mintAddress, { customRpc = "" } = {}) {
  const endpoints = customRpc ? [customRpc, ...DEFAULT_SOLANA_RPCS] : DEFAULT_SOLANA_RPCS;
  let lastError = null;

  for (const rpc of endpoints) {
    try {
      const result = await rpcCall(rpc, "getAccountInfo", [mintAddress, { encoding: "jsonParsed" }]);
      const val = result?.value;
      if (!val) {
        return { error: "Account not found on Solana mainnet", rpcUsed: rpc };
      }

      const program = val.owner;
      const parsedInfo = val.data?.parsed?.info || {};
      const extensionsRaw = Array.isArray(parsedInfo.extensions) ? parsedInfo.extensions : [];
      const extensions = extensionsRaw.map((e) => e?.extension).filter(Boolean);

      return {
        mint: mintAddress,
        rpcUsed: rpc,
        program,
        isToken2022: program === TOKEN_2022_PROGRAM,
        decimals: parsedInfo.decimals ?? null,
        supply: parsedInfo.supply ?? null,
        mintAuthority: parsedInfo.mintAuthority ?? null,
        freezeAuthority: parsedInfo.freezeAuthority ?? null,
        extensions,
        extensionsRaw,
        error: null,
      };
    } catch (err) {
      lastError = err.message;
    }
  }

  return { error: lastError || "All Solana RPC endpoints failed", rpcUsed: null };
}

/**
 * Read-only Jupiter quote check (~0.5 SOL swap depth) to verify live route & price impact.
 * Never signs or broadcasts transactions.
 */
export async function previewJupiterLiquidityImpact(targetMint, amountLamports = "500000000") {
  if (!targetMint || targetMint === SOL_MINT) return null;
  try {
    const url = `${JUP_QUOTE_URL}?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(targetMint)}&amount=${amountLamports}&slippageBps=100`;
    const r = await fetch(url, { headers: { Accept: "application/json" } });
    if (!r.ok) return { routable: false, status: r.status };
    const q = await r.json();
    const priceImpactPct = q?.priceImpactPct != null ? Number(q.priceImpactPct) : null;
    const hops = Array.isArray(q?.routePlan) ? q.routePlan.length : 0;
    return {
      routable: Boolean(q?.outAmount),
      outAmount: q?.outAmount || "0",
      priceImpactPct,
      hops,
      labels: (q?.routePlan || []).map((step) => step?.swapInfo?.label).filter(Boolean),
    };
  } catch {
    return null;
  }
}
