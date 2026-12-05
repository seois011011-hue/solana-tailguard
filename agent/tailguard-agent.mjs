#!/usr/bin/env node
/**
 * TailGuard Autonomous Solana Long-Tail Research & Risk Policy Agent
 * Usage:
 *   node agent/tailguard-agent.mjs --mode trending --limit 5
 *   node agent/tailguard-agent.mjs --mode new --limit 5 --min-liq 50000
 *   node agent/tailguard-agent.mjs --mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
 *   node agent/tailguard-agent.mjs --json
 *
 * Strictly read-only: verifies on-chain Solana state + CoinGecko market metrics +
 * read-only Jupiter quote impact; never holds or signs with private keys.
 */

import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_POLICY,
  assessPoolRisk,
  normalizePool,
} from "../src/scoring.mjs";
import {
  buildIncludedMap,
  fetchBenchmarkPrices,
  fetchSolanaPools,
  fetchTokenPoolsAndInfo,
  fetchTokenSecurityInfo,
} from "../src/coingecko.mjs";
import {
  inspectOnchainMint,
  previewJupiterLiquidityImpact,
} from "../src/solana-rpc.mjs";

function parseArgs(argv) {
  const opts = {
    mode: "trending",
    mint: "",
    limit: 5,
    json: false,
    out: "",
    rpc: process.env.SOLANA_RPC_URL || "",
    cgKey: process.env.COINGECKO_API_KEY || "",
    cgPro: process.env.COINGECKO_PRO === "1",
    policy: { ...DEFAULT_POLICY },
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--mode") opts.mode = next() || "trending";
    else if (a === "--mint") opts.mint = next() || "";
    else if (a === "--limit") opts.limit = Math.max(1, Math.min(20, Number(next()) || 5));
    else if (a === "--min-liq") opts.policy.minLiquidityUsd = Number(next()) || DEFAULT_POLICY.minLiquidityUsd;
    else if (a === "--max-fdv-liq") opts.policy.maxFdvToLiq = Number(next()) || DEFAULT_POLICY.maxFdvToLiq;
    else if (a === "--max-top10") opts.policy.maxTop10Pct = Number(next()) || DEFAULT_POLICY.maxTop10Pct;
    else if (a === "--allow-mint-auth") opts.policy.requireRevokedMint = false;
    else if (a === "--allow-freeze-auth") opts.policy.requireRevokedFreeze = false;
    else if (a === "--rpc") opts.rpc = next() || "";
    else if (a === "--out") opts.out = next() || "";
    else if (a === "--json") opts.json = true;
    else if (a === "-h" || a === "--help") {
      console.log(`TailGuard Autonomous Agent CLI (Data by CoinGecko API)
Options:
  --mode <trending|new>    Scan Solana trending or newly launched pools (default: trending)
  --mint <SOLANA_MINT>     Audit a specific Solana token mint directly
  --limit <1..20>          Number of pools to inspect deeply via Solana RPC (default: 5)
  --min-liq <USD>          Minimum pool reserve USD (default: 25000)
  --max-fdv-liq <ratio>    Maximum FDV / liquidity ratio (default: 80)
  --max-top10 <pct>        Maximum top-10 holder % (default: 45)
  --allow-mint-auth        Do not auto-reject active mintAuthority
  --allow-freeze-auth      Do not auto-reject active freezeAuthority
  --rpc <url>              Custom Solana RPC endpoint
  --json                   Emit full JSON report to stdout
  --out <file>             Write JSON digest to file`);
      process.exit(0);
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bench = await fetchBenchmarkPrices({ apiKey: opts.cgKey, isPro: opts.cgPro });

  let pools = [];
  let tokenInfoCache = new Map();
  let feedLive = true;

  if (opts.mint) {
    const res = await fetchTokenPoolsAndInfo(opts.mint);
    feedLive = res.live;
    if (res.tokenInfo) tokenInfoCache.set(opts.mint, res.tokenInfo);
    const inc = buildIncludedMap(res.poolsPayload);
    pools = (res.poolsPayload?.data || []).slice(0, opts.limit).map((p) => normalizePool(p, inc));
    if (pools.length === 0) {
      // Synthesize minimal wrapper so mint RPC audit still completes even if no GT pools returned.
      pools = [{
        poolAddress: "direct-mint-only",
        name: `${res.tokenInfo?.symbol || "TOKEN"} (Direct Mint)`,
        dex: "Solana Mainnet",
        baseMint: opts.mint,
        quoteMint: "",
        baseSymbol: res.tokenInfo?.symbol || "TOKEN",
        baseName: res.tokenInfo?.name || opts.mint.slice(0, 8),
        quoteSymbol: "SOL",
        priceUsd: 0,
        reserveUsd: 0,
        fdvUsd: 0,
        marketCapUsd: 0,
        vol24hUsd: 0,
        fdvToLiq: 0,
        volToLiq: 0,
        changeM5: 0,
        changeH1: 0,
        changeH24: 0,
        buys1h: 0,
        sells1h: 0,
        tx1h: 0,
        buyRatio1h: 0.5,
        ageHours: null,
        createdAt: null,
      }];
    }
  } else {
    const res = await fetchSolanaPools(opts.mode);
    feedLive = res.live;
    const inc = buildIncludedMap(res.payload);
    pools = (res.payload?.data || []).slice(0, opts.limit).map((p) => normalizePool(p, inc));
  }

  const results = [];
  for (let i = 0; i < pools.length; i++) {
    const pool = pools[i];
    let tokenInfo = tokenInfoCache.get(pool.baseMint) || null;
    if (!tokenInfo && pool.baseMint) {
      tokenInfo = await fetchTokenSecurityInfo(pool.baseMint);
      if (tokenInfo) tokenInfoCache.set(pool.baseMint, tokenInfo);
      await sleep(220); // Gentle pacing to respect public API rate limits
    }
    const onchainMint = pool.baseMint ? await inspectOnchainMint(pool.baseMint, { customRpc: opts.rpc }) : null;
    const jupiter = pool.baseMint ? await previewJupiterLiquidityImpact(pool.baseMint) : null;
    const risk = assessPoolRisk(pool, { tokenInfo, onchainMint, policy: opts.policy });

    results.push({
      pool,
      onchainMint,
      tokenInfoSummary: tokenInfo
        ? {
            gtScore: tokenInfo.gt_score ?? null,
            holders: tokenInfo.holders?.count ?? null,
            top10Pct: tokenInfo.holders?.distribution_percentage?.top_10 ?? null,
            isHoneypot: tokenInfo.is_honeypot ?? null,
          }
        : null,
      jupiterPreview: jupiter,
      risk,
    });
  }

  const report = {
    generatedAt: new Date().toISOString(),
    attribution: "Data by CoinGecko API",
    mode: opts.mint ? `mint:${opts.mint}` : opts.mode,
    feedLive,
    solBenchmarkUsd: bench.data?.solana?.usd ?? null,
    policy: opts.policy,
    summary: {
      total: results.length,
      pass: results.filter((r) => r.risk.agentDecision === "PASS_CANDIDATE").length,
      watch: results.filter((r) => r.risk.agentDecision === "HOLD_WATCH").length,
      reject: results.filter((r) => r.risk.agentDecision === "REJECT_RISK").length,
    },
    results,
  };

  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, JSON.stringify(report, null, 2), "utf8");
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`\nTAILGUARD Autonomous Solana Long-Tail Agent  [Data by CoinGecko API]`);
  console.log(`Mode: ${report.mode} | Live Feed: ${feedLive ? "YES" : "FALLBACK_SNAPSHOT"} | SOL: $${report.solBenchmarkUsd ?? "N/A"}`);
  console.log(`Policy: minLiq=$${opts.policy.minLiquidityUsd} | maxFDV/Liq=${opts.policy.maxFdvToLiq}x | maxTop10=${opts.policy.maxTop10Pct}% | revokedMint=${opts.policy.requireRevokedMint} | revokedFreeze=${opts.policy.requireRevokedFreeze}`);
  console.log(`Summary: PASS=${report.summary.pass} | WATCH=${report.summary.watch} | REJECT=${report.summary.reject}\n`);

  for (const item of results) {
    const { pool, risk, onchainMint, jupiterPreview } = item;
    const rpcTag = onchainMint && !onchainMint.error
      ? (onchainMint.isToken2022 ? `Token-2022[${onchainMint.extensions.join(",") || "base"}]` : "SPL")
      : "RPC-N/A";
    const jupTag = jupiterPreview?.routable
      ? `Jup(0.5SOL impact=${jupiterPreview.priceImpactPct != null ? jupiterPreview.priceImpactPct.toFixed(2) + "%" : "?"})`
      : "Jup(N/A)";
    console.log(`[${risk.agentDecision.padEnd(14)}] Score=${String(risk.score).padStart(3)} (${risk.tier.padEnd(8)}) | ${pool.name.padEnd(18)} | Liq=$${Math.round(pool.reserveUsd).toLocaleString().padStart(10)} | FDV/Liq=${pool.fdvToLiq.toFixed(1)}x | ${rpcTag} | ${jupTag}`);
    if (risk.flags.length > 0) {
      console.log(`   Flags: ${risk.flags.map((f) => `${f.severity}:${f.id}`).join(", ")}`);
    }
    if (risk.policyBreaches.length > 0) {
      console.log(`   Breaches: ${risk.policyBreaches.join(" ; ")}`);
    }
  }
}

main().catch((err) => {
  console.error("Agent error:", err);
  process.exit(1);
});
