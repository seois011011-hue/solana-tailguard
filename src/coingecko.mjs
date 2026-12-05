import { FALLBACK_POOLS_PAYLOAD, FALLBACK_PRICES } from "./fallback-snapshot.mjs";

const GT_BASE = "https://api.geckoterminal.com/api/v2";
const CG_FREE_BASE = "https://api.coingecko.com/api/v3";
const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3";

const cache = new Map();
const CACHE_TTL_MS = 45_000;

function getCached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.val;
  return null;
}

function setCached(key, val) {
  cache.set(key, { ts: Date.now(), val });
  return val;
}

function cgHeaders(apiKey, isPro) {
  const headers = { Accept: "application/json" };
  if (apiKey) {
    headers[isPro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = apiKey;
  }
  return headers;
}

export function buildIncludedMap(payload) {
  const map = new Map();
  for (const item of payload?.included || []) {
    if (item?.id) map.set(item.id, item);
  }
  return map;
}

export async function fetchBenchmarkPrices({ apiKey = "", isPro = false } = {}) {
  const cacheKey = `prices:${Boolean(apiKey)}:${Boolean(isPro)}`;
  const cached = getCached(cacheKey);
  if (cached) return { data: cached, live: true };

  const base = apiKey && isPro ? CG_PRO_BASE : CG_FREE_BASE;
  const url = `${base}/simple/price?ids=solana,jupiter-exchange-solana,bonk&vs_currencies=usd&include_24hr_change=true`;
  try {
    const res = await fetch(url, { headers: cgHeaders(apiKey, isPro) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    setCached(cacheKey, data);
    return { data, live: true };
  } catch (err) {
    return { data: FALLBACK_PRICES, live: false, warning: err.message };
  }
}

export async function fetchSolanaPools(mode = "trending", { page = 1 } = {}) {
  const endpoint = mode === "new" ? "new_pools" : "trending_pools";
  const cacheKey = `gt:pools:${endpoint}:${page}`;
  const cached = getCached(cacheKey);
  if (cached) return { payload: cached, live: true };

  const url = `${GT_BASE}/networks/solana/${endpoint}?page=${page}&include=base_token,quote_token,dex`;
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`GeckoTerminal HTTP ${res.status}`);
    const payload = await res.json();
    setCached(cacheKey, payload);
    return { payload, live: true };
  } catch (err) {
    return { payload: FALLBACK_POOLS_PAYLOAD, live: false, warning: err.message };
  }
}

export async function fetchTokenPoolsAndInfo(mintAddress) {
  const mint = (mintAddress || "").trim();
  if (!mint) throw new Error("Mint address is required");

  const infoUrl = `${GT_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/info`;
  const poolsUrl = `${GT_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/pools?page=1&include=base_token,quote_token,dex`;

  const infoKey = `gt:info:${mint}`;
  const poolsKey = `gt:tpools:${mint}`;

  let tokenInfo = getCached(infoKey);
  if (!tokenInfo) {
    try {
      const r = await fetch(infoUrl, { headers: { Accept: "application/json" } });
      if (r.ok) {
        const j = await r.json();
        tokenInfo = j?.data?.attributes || null;
        if (tokenInfo) setCached(infoKey, tokenInfo);
      }
    } catch {
      tokenInfo = null;
    }
  }

  let poolsPayload = getCached(poolsKey);
  let live = true;
  if (!poolsPayload) {
    try {
      const r = await fetch(poolsUrl, { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      poolsPayload = await r.json();
      setCached(poolsKey, poolsPayload);
    } catch {
      live = false;
      poolsPayload = { data: [], included: [] };
    }
  }

  return { tokenInfo, poolsPayload, live };
}

export async function fetchTokenSecurityInfo(mintAddress) {
  const mint = (mintAddress || "").trim();
  if (!mint) return null;
  const key = `gt:info:${mint}`;
  const cached = getCached(key);
  if (cached) return cached;

  try {
    const r = await fetch(`${GT_BASE}/networks/solana/tokens/${encodeURIComponent(mint)}/info`, {
      headers: { Accept: "application/json" },
    });
    if (!r.ok) return null;
    const j = await r.json();
    const attrs = j?.data?.attributes || null;
    if (attrs) setCached(key, attrs);
    return attrs;
  } catch {
    return null;
  }
}
