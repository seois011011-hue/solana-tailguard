// Deterministic Solana Long-Tail Pool Risk & Microstructure Engine.
// Runs identically in both Browser ES modules and Node.js CLI / tests.

export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const SPL_TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export const DEFAULT_POLICY = {
  minLiquidityUsd: 25000,
  maxFdvToLiq: 80,
  maxTop10Pct: 45,
  requireRevokedMint: true,
  requireRevokedFreeze: true,
  blockPermanentDelegate: true,
  minPoolAgeHours: 1,
};

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function stripSolanaPrefix(id) {
  if (!id || typeof id !== "string") return "";
  return id.startsWith("solana_") ? id.slice(7) : id;
}

/**
 * Normalize a raw GeckoTerminal pool payload entry + included map into a clean record.
 */
export function normalizePool(rawPool, includedMap = new Map(), nowMs = Date.now()) {
  const attrs = rawPool?.attributes || {};
  const rels = rawPool?.relationships || {};

  const baseId = rels.base_token?.data?.id || "";
  const quoteId = rels.quote_token?.data?.id || "";
  const dexId = rels.dex?.data?.id || "";

  const baseToken = includedMap.get(baseId)?.attributes || {};
  const quoteToken = includedMap.get(quoteId)?.attributes || {};
  const dexObj = includedMap.get(dexId)?.attributes || {};

  const baseMint = baseToken.address || stripSolanaPrefix(baseId);
  const quoteMint = quoteToken.address || stripSolanaPrefix(quoteId);

  const reserveUsd = toNum(attrs.reserve_in_usd, 0);
  const fdvUsd = toNum(attrs.fdv_usd, toNum(attrs.market_cap_usd, 0));
  const marketCapUsd = toNum(attrs.market_cap_usd, fdvUsd);
  const vol24hUsd = toNum(attrs.volume_usd?.h24, 0);
  const priceUsd = toNum(attrs.base_token_price_usd, 0);

  const pct = attrs.price_change_percentage || {};
  const h1Tx = attrs.transactions?.h1 || {};
  const buys1h = toNum(h1Tx.buys, 0);
  const sells1h = toNum(h1Tx.sells, 0);
  const tx1h = buys1h + sells1h;

  const createdMs = attrs.pool_created_at ? Date.parse(attrs.pool_created_at) : NaN;
  const ageHours = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 3600000) : null;

  return {
    poolAddress: attrs.address || stripSolanaPrefix(rawPool?.id),
    name: attrs.name || `${baseToken.symbol || "?"} / ${quoteToken.symbol || "?"}`,
    dex: dexObj.name || dexId || "Solana DEX",
    baseMint,
    quoteMint,
    baseSymbol: baseToken.symbol || (attrs.name ? attrs.name.split("/")[0].trim() : "TOKEN"),
    baseName: baseToken.name || baseToken.symbol || "Unknown Token",
    quoteSymbol: quoteToken.symbol || "SOL",
    priceUsd,
    reserveUsd,
    fdvUsd,
    marketCapUsd,
    vol24hUsd,
    fdvToLiq: reserveUsd > 0 && fdvUsd > 0 ? fdvUsd / reserveUsd : 0,
    volToLiq: reserveUsd > 0 ? vol24hUsd / reserveUsd : 0,
    changeM5: toNum(pct.m5, 0),
    changeH1: toNum(pct.h1, 0),
    changeH24: toNum(pct.h24, 0),
    buys1h,
    sells1h,
    tx1h,
    buyRatio1h: tx1h > 0 ? buys1h / tx1h : 0.5,
    ageHours,
    createdAt: attrs.pool_created_at || null,
  };
}

/**
 * Evaluate CoinGecko token metadata + live Solana on-chain RPC mint telemetry + pool microstructure.
 */
export function assessPoolRisk(pool, { tokenInfo = null, onchainMint = null, policy = DEFAULT_POLICY } = {}) {
  let score = 100;
  const flags = [];

  const addFlag = (id, severity, penalty, message) => {
    flags.push({ id, severity, penalty, message });
    score -= penalty;
  };

  // --- 1. On-Chain Mint Security (Solana RPC primary, CoinGecko tokenInfo secondary cross-check) ---
  const rpcActive = Boolean(onchainMint && !onchainMint.error);
  const hasMintAuthority = rpcActive
    ? onchainMint.mintAuthority !== null && onchainMint.mintAuthority !== undefined
    : tokenInfo?.mint_authority === "yes";

  const hasFreezeAuthority = rpcActive
    ? onchainMint.freezeAuthority !== null && onchainMint.freezeAuthority !== undefined
    : tokenInfo?.freeze_authority === "yes";

  const isToken2022 = rpcActive && onchainMint.program === TOKEN_2022_PROGRAM;
  const extensions = rpcActive ? onchainMint.extensions || [] : [];

  if (hasMintAuthority) {
    addFlag(
      "MINT_AUTHORITY_ACTIVE",
      "HIGH",
      24,
      `Active mint authority allows unbounded token supply minting${rpcActive ? " (verified via live Solana RPC)" : ""}.`,
    );
  }
  if (hasFreezeAuthority) {
    addFlag(
      "FREEZE_AUTHORITY_ACTIVE",
      "CRITICAL",
      28,
      `Active freeze authority lets admin freeze holder/pool token accounts${rpcActive ? " (verified via live Solana RPC)" : ""}.`,
    );
  }
  if (rpcActive && tokenInfo) {
    const cgSaysMintNo = tokenInfo.mint_authority === "no";
    const cgSaysFreezeNo = tokenInfo.freeze_authority === "no";
    if ((cgSaysMintNo && hasMintAuthority) || (cgSaysFreezeNo && hasFreezeAuthority)) {
      addFlag(
        "OFFCHAIN_ONCHAIN_MISMATCH",
        "CRITICAL",
        18,
        "On-chain RPC shows active authority contradicting off-chain metadata.",
      );
    }
  }

  // Token-2022 dangerous extensions
  if (isToken2022) {
    if (extensions.includes("permanentDelegate")) {
      addFlag(
        "TOKEN2022_PERMANENT_DELEGATE",
        "CRITICAL",
        30,
        "Token-2022 permanentDelegate extension allows arbitrary third-party transfer/burn from any holder.",
      );
    }
    if (extensions.includes("transferHook")) {
      addFlag(
        "TOKEN2022_TRANSFER_HOOK",
        "HIGH",
        16,
        "Token-2022 transferHook executes external program logic on every transfer/swap.",
      );
    }
    if (extensions.includes("transferFeeConfig")) {
      addFlag(
        "TOKEN2022_TRANSFER_FEE",
        "MEDIUM",
        10,
        "Token-2022 transferFeeConfig applies protocol-level fee withholding on transfers.",
      );
    }
    if (extensions.includes("mintCloseAuthority")) {
      addFlag(
        "TOKEN2022_MINT_CLOSE",
        "MEDIUM",
        8,
        "Token-2022 mintCloseAuthority present.",
      );
    }
    if (extensions.includes("defaultAccountState")) {
      addFlag(
        "TOKEN2022_DEFAULT_STATE",
        "MEDIUM",
        10,
        "Token-2022 defaultAccountState customizes initial account freeze state.",
      );
    }
  }

  if (tokenInfo?.is_honeypot === true) {
    addFlag("COINGECKO_HONEYPOT_FLAG", "CRITICAL", 40, "CoinGecko security telemetry flags token as honeypot.");
  }

  // --- 2. Holder Concentration ---
  const top10Pct =
    tokenInfo?.holders?.distribution_percentage?.top_10 != null
      ? toNum(tokenInfo.holders.distribution_percentage.top_10, null)
      : onchainMint?.top10Pct ?? null;
  const devHoldPct =
    tokenInfo?.developer_holding_percentage != null ? toNum(tokenInfo.developer_holding_percentage, null) : null;
  const holderCount = tokenInfo?.holders?.count != null ? toNum(tokenInfo.holders.count, null) : null;

  if (top10Pct !== null) {
    if (top10Pct >= 75) {
      addFlag("EXTREME_TOP10_CONCENTRATION", "CRITICAL", 26, `Top-10 holders control ${top10Pct.toFixed(1)}% of supply.`);
    } else if (top10Pct >= 50) {
      addFlag("HIGH_TOP10_CONCENTRATION", "HIGH", 15, `Top-10 holders control ${top10Pct.toFixed(1)}% of supply.`);
    } else if (top10Pct >= 35) {
      addFlag("ELEVATED_TOP10_CONCENTRATION", "MEDIUM", 7, `Top-10 concentration is ${top10Pct.toFixed(1)}%.`);
    }
  }
  if (devHoldPct !== null && devHoldPct >= 10) {
    addFlag("HIGH_DEV_HOLDING", "HIGH", 14, `Developer wallet holds ${devHoldPct.toFixed(1)}% of supply.`);
  }

  // --- 3. Pool Liquidity & Long-Tail Microstructure ---
  if (pool.reserveUsd > 0 && pool.reserveUsd < 10000) {
    addFlag("MICRO_LIQUIDITY", "HIGH", 22, `Very thin pool reserve ($${Math.round(pool.reserveUsd).toLocaleString()}).`);
  } else if (pool.reserveUsd > 0 && pool.reserveUsd < 25000) {
    addFlag("THIN_LIQUIDITY", "MEDIUM", 12, `Thin pool reserve ($${Math.round(pool.reserveUsd).toLocaleString()}).`);
  } else if (pool.reserveUsd === 0) {
    addFlag("ZERO_RESERVE_DATA", "HIGH", 20, "Zero reported USD reserve in pool.");
  }

  if (pool.fdvToLiq >= 200) {
    addFlag("EXTREME_FDV_LIQ_RATIO", "HIGH", 20, `FDV / Liquidity is ${pool.fdvToLiq.toFixed(0)}x (severe overhang).`);
  } else if (pool.fdvToLiq >= 60) {
    addFlag("ELEVATED_FDV_LIQ_RATIO", "MEDIUM", 10, `FDV / Liquidity is ${pool.fdvToLiq.toFixed(1)}x.`);
  }

  if (pool.volToLiq >= 35 && pool.reserveUsd < 250000) {
    addFlag(
      "HYPER_TURNOVER_ANOMALY",
      "HIGH",
      14,
      `24h volume / reserve is ${pool.volToLiq.toFixed(1)}x (potential wash/bot churn).`,
    );
  }

  if (Math.abs(pool.changeM5) >= 35 || Math.abs(pool.changeH1) >= 85) {
    addFlag(
      "EXTREME_PRICE_VELOCITY",
      "MEDIUM",
      10,
      `Extreme short-horizon volatility (5m: ${pool.changeM5.toFixed(1)}%, 1h: ${pool.changeH1.toFixed(1)}%).`,
    );
  }

  if (pool.tx1h >= 25 && (pool.buyRatio1h >= 0.94 || pool.buyRatio1h <= 0.06)) {
    addFlag(
      "ONE_SIDED_ORDERFLOW",
      "HIGH",
      15,
      `1h orderflow strongly one-sided (${pool.buys1h} buys / ${pool.sells1h} sells — check sellability).`,
    );
  }

  if (pool.ageHours !== null && pool.ageHours < 6) {
    addFlag("ULTRA_FRESH_POOL", "MEDIUM", 10, `Pool deployed ${pool.ageHours.toFixed(1)}h ago.`);
  } else if (pool.ageHours !== null && pool.ageHours < 24) {
    addFlag("FRESH_POOL_24H", "LOW", 5, `Pool age is ${pool.ageHours.toFixed(1)}h.`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const tier =
    score >= 80 ? "SAFE" : score >= 60 ? "WATCH" : score >= 40 ? "ELEVATED" : "CRITICAL";

  // --- 4. Deterministic Autonomous Agent Policy Check ---
  const policyBreaches = [];
  if (pool.reserveUsd < policy.minLiquidityUsd) {
    policyBreaches.push(`Liq $${Math.round(pool.reserveUsd).toLocaleString()} < $${policy.minLiquidityUsd.toLocaleString()}`);
  }
  if (pool.fdvToLiq > policy.maxFdvToLiq) {
    policyBreaches.push(`FDV/Liq ${pool.fdvToLiq.toFixed(1)}x > ${policy.maxFdvToLiq}x`);
  }
  if (top10Pct !== null && top10Pct > policy.maxTop10Pct) {
    policyBreaches.push(`Top10 ${top10Pct.toFixed(1)}% > ${policy.maxTop10Pct}%`);
  }
  if (policy.requireRevokedMint && hasMintAuthority) {
    policyBreaches.push("Mint authority active");
  }
  if (policy.requireRevokedFreeze && hasFreezeAuthority) {
    policyBreaches.push("Freeze authority active");
  }
  if (policy.blockPermanentDelegate && extensions.includes("permanentDelegate")) {
    policyBreaches.push("Token-2022 permanentDelegate active");
  }
  if (pool.ageHours !== null && pool.ageHours < policy.minPoolAgeHours) {
    policyBreaches.push(`Age ${pool.ageHours.toFixed(1)}h < ${policy.minPoolAgeHours}h`);
  }

  let agentDecision = "PASS_CANDIDATE";
  if (policyBreaches.length > 0 || score < 55) {
    agentDecision = "REJECT_RISK";
  } else if (score < 75) {
    agentDecision = "HOLD_WATCH";
  }

  return {
    score,
    tier,
    flags,
    policyBreaches,
    agentDecision,
    signals: {
      hasMintAuthority,
      hasFreezeAuthority,
      isToken2022,
      extensions,
      top10Pct,
      devHoldPct,
      holderCount,
      gtScore: tokenInfo?.gt_score ?? null,
      rpcVerified: rpcActive,
    },
  };
}
