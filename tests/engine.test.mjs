import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POLICY,
  SPL_TOKEN_PROGRAM,
  TOKEN_2022_PROGRAM,
  assessPoolRisk,
  normalizePool,
} from "../src/scoring.mjs";
import { FALLBACK_POOLS_PAYLOAD } from "../src/fallback-snapshot.mjs";
import { buildIncludedMap } from "../src/coingecko.mjs";

function makePool(overrides = {}) {
  return {
    poolAddress: "PoolTest111",
    name: "TEST / SOL",
    dex: "Raydium",
    baseMint: "MintTest111",
    quoteMint: "So11111111111111111111111111111111111111112",
    baseSymbol: "TEST",
    baseName: "Test Token",
    quoteSymbol: "SOL",
    priceUsd: 0.1,
    reserveUsd: 250_000,
    fdvUsd: 1_000_000,
    marketCapUsd: 1_000_000,
    vol24hUsd: 180_000,
    fdvToLiq: 4,
    volToLiq: 0.72,
    changeM5: 0.5,
    changeH1: 2.0,
    changeH24: 5.0,
    buys1h: 60,
    sells1h: 55,
    tx1h: 115,
    buyRatio1h: 60 / 115,
    ageHours: 720,
    createdAt: "2025-01-01T00:00:00Z",
    ...overrides,
  };
}

test("clean established SPL pool scores SAFE and passes default agent policy", () => {
  const pool = makePool();
  const res = assessPoolRisk(pool, {
    tokenInfo: { mint_authority: "no", freeze_authority: "no", holders: { distribution_percentage: { top_10: "18.5" }, count: 4200 } },
    onchainMint: { program: SPL_TOKEN_PROGRAM, mintAuthority: null, freezeAuthority: null, extensions: [], error: null },
    policy: DEFAULT_POLICY,
  });
  assert.equal(res.score, 100);
  assert.equal(res.tier, "SAFE");
  assert.equal(res.agentDecision, "PASS_CANDIDATE");
  assert.equal(res.flags.length, 0);
});

test("Token-2022 permanentDelegate + transferHook + active freezeAuthority trigger CRITICAL/REJECT_RISK", () => {
  const pool = makePool();
  const res = assessPoolRisk(pool, {
    onchainMint: {
      program: TOKEN_2022_PROGRAM,
      mintAuthority: "Auth111",
      freezeAuthority: "Freeze111",
      extensions: ["permanentDelegate", "transferHook"],
      error: null,
    },
    policy: DEFAULT_POLICY,
  });
  const ids = res.flags.map((f) => f.id);
  assert.ok(ids.includes("MINT_AUTHORITY_ACTIVE"));
  assert.ok(ids.includes("FREEZE_AUTHORITY_ACTIVE"));
  assert.ok(ids.includes("TOKEN2022_PERMANENT_DELEGATE"));
  assert.ok(ids.includes("TOKEN2022_TRANSFER_HOOK"));
  assert.equal(res.tier, "CRITICAL");
  assert.equal(res.agentDecision, "REJECT_RISK");
});

test("off-chain vs on-chain authority mismatch is caught", () => {
  const pool = makePool();
  const res = assessPoolRisk(pool, {
    tokenInfo: { mint_authority: "no", freeze_authority: "no" },
    onchainMint: { program: SPL_TOKEN_PROGRAM, mintAuthority: null, freezeAuthority: "HiddenFreeze111", extensions: [], error: null },
  });
  assert.ok(res.flags.some((f) => f.id === "OFFCHAIN_ONCHAIN_MISMATCH"));
});

test("micro liquidity, extreme FDV/Liq, wash churn, concentration, and one-sided orderflow penalize score", () => {
  const pool = makePool({
    reserveUsd: 4000,
    fdvUsd: 1_200_000,
    fdvToLiq: 300,
    vol24hUsd: 200_000,
    volToLiq: 50,
    changeM5: 42,
    buys1h: 50,
    sells1h: 0,
    tx1h: 50,
    buyRatio1h: 1.0,
    ageHours: 2,
  });
  const res = assessPoolRisk(pool, {
    tokenInfo: { holders: { distribution_percentage: { top_10: "82.0" } } },
  });
  const ids = new Set(res.flags.map((f) => f.id));
  assert.ok(ids.has("MICRO_LIQUIDITY"));
  assert.ok(ids.has("EXTREME_FDV_LIQ_RATIO"));
  assert.ok(ids.has("HYPER_TURNOVER_ANOMALY"));
  assert.ok(ids.has("EXTREME_PRICE_VELOCITY"));
  assert.ok(ids.has("ONE_SIDED_ORDERFLOW"));
  assert.ok(ids.has("ULTRA_FRESH_POOL"));
  assert.ok(ids.has("EXTREME_TOP10_CONCENTRATION"));
  assert.equal(res.tier, "CRITICAL");
  assert.equal(res.agentDecision, "REJECT_RISK");
});

test("fallback snapshot normalizes cleanly with included tokens and DEX metadata", () => {
  const inc = buildIncludedMap(FALLBACK_POOLS_PAYLOAD);
  const pools = FALLBACK_POOLS_PAYLOAD.data.map((p) => normalizePool(p, inc));
  assert.equal(pools.length, 4);
  assert.equal(pools[0].baseSymbol, "QI");
  assert.equal(pools[0].baseMint, "8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ");
  assert.ok(pools[1].reserveUsd > 1_000_000);
});
