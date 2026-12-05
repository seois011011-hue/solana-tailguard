import {
  DEFAULT_POLICY,
  assessPoolRisk,
  normalizePool,
} from "./src/scoring.mjs";
import {
  buildIncludedMap,
  fetchBenchmarkPrices,
  fetchSolanaPools,
  fetchTokenPoolsAndInfo,
  fetchTokenSecurityInfo,
} from "./src/coingecko.mjs";
import {
  inspectOnchainMint,
  previewJupiterLiquidityImpact,
} from "./src/solana-rpc.mjs";

const state = {
  mode: "trending", // trending | new | mint
  filter: "all",    // all | pass | risky | fresh
  pools: [],
  tokenInfoByMint: new Map(),
  rpcByMint: new Map(),
  jupByMint: new Map(),
  selectedPoolAddress: null,
  feedLive: true,
  apiKey: "",
  isPro: false,
  customRpc: "",
  policy: { ...DEFAULT_POLICY },
};

const $ = (id) => document.getElementById(id);

function esc(val) {
  return String(val ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtUsd(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num) || num <= 0) return "$0";
  if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `$${(num / 1e3).toFixed(1)}K`;
  return `$${num.toFixed(0)}`;
}

function fmtPct(n) {
  const num = Number(n || 0);
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(1)}%`;
}

function readPolicyFromInputs() {
  state.policy = {
    minLiquidityUsd: Math.max(0, Number($("polMinLiq").value) || 0),
    maxFdvToLiq: Math.max(1, Number($("polMaxFdv").value) || 80),
    maxTop10Pct: Math.max(5, Math.min(100, Number($("polMaxTop10").value) || 45)),
    minPoolAgeHours: Math.max(0, Number($("polMinAge").value) || 0),
    requireRevokedMint: $("polMintRevoked").checked,
    requireRevokedFreeze: $("polFreezeRevoked").checked,
    blockPermanentDelegate: $("polBlockPermDel").checked,
  };
}

function evaluateAll() {
  return state.pools.map((pool) => {
    const tokenInfo = state.tokenInfoByMint.get(pool.baseMint) || null;
    const onchainMint = state.rpcByMint.get(pool.baseMint) || null;
    const jupiter = state.jupByMint.get(pool.baseMint) || null;
    const risk = assessPoolRisk(pool, { tokenInfo, onchainMint, policy: state.policy });
    return { pool, tokenInfo, onchainMint, jupiter, risk };
  });
}

function renderRadarSvg(pool, risk) {
  // 5-axis normalized safety scores [0..1]
  const liqScore = Math.min(1, Math.log10(Math.max(pool.reserveUsd, 100) / 1000 + 1) / 3);
  const authScore = (risk.signals.hasMintAuthority ? 0.25 : 0.6) + (risk.signals.hasFreezeAuthority ? 0 : 0.4);
  const holderScore = risk.signals.top10Pct != null ? Math.max(0.05, 1 - risk.signals.top10Pct / 100) : 0.55;
  const fdvScore = pool.fdvToLiq > 0 ? Math.max(0.05, 1 - Math.min(pool.fdvToLiq, 200) / 200) : 0.6;
  const flowScore = Math.max(0.1, 1 - Math.abs(pool.buyRatio1h - 0.5) * 2);

  const axes = [
    { label: "Liquidity", v: liqScore },
    { label: "MintAuth", v: authScore },
    { label: "Holders", v: holderScore },
    { label: "FDV/Liq", v: fdvScore },
    { label: "Orderflow", v: flowScore },
  ];

  const cx = 135;
  const cy = 112;
  const maxR = 72;
  const n = axes.length;

  const pt = (idx, rScale) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / n;
    return [cx + maxR * rScale * Math.cos(angle), cy + maxR * rScale * Math.sin(angle)];
  };

  const rings = [0.33, 0.66, 1.0].map((s) => {
    const coords = axes.map((_, i) => pt(i, s).map((x) => x.toFixed(1)).join(",")).join(" ");
    return `<polygon points="${coords}" fill="none" stroke="#223149" stroke-width="1"/>`;
  }).join("");

  const spokes = axes.map((ax, i) => {
    const [x, y] = pt(i, 1);
    const [lx, ly] = pt(i, 1.24);
    return `
      <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#223149" stroke-width="1"/>
      <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="#8a9bb5" font-size="10" text-anchor="middle" dominant-baseline="middle">${esc(ax.label)}</text>
    `;
  }).join("");

  const polyPts = axes.map((ax, i) => pt(i, Math.max(0.12, ax.v)).map((x) => x.toFixed(1)).join(",")).join(" ");
  const fill = risk.score >= 75 ? "rgba(56,232,181,0.22)" : risk.score >= 55 ? "rgba(244,183,64,0.22)" : "rgba(255,93,115,0.24)";
  const stroke = risk.score >= 75 ? "#38e8b5" : risk.score >= 55 ? "#f4b740" : "#ff5d73";

  return `
    <svg width="270" height="220" viewBox="0 0 270 220" aria-label="Risk radar">
      ${rings}
      ${spokes}
      <polygon points="${polyPts}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      <text x="${cx}" y="${cy}" fill="#e6edf7" font-size="18" font-weight="700" font-family="monospace" text-anchor="middle" dominant-baseline="middle">${risk.score}</text>
    </svg>
  `;
}

function renderDetail(item) {
  if (!item) {
    $("detailTitle").textContent = "Select a Pool";
    $("detailBadge").className = "badge";
    $("detailBadge").textContent = "--";
    $("radarMount").innerHTML = "";
    $("detailMeta").innerHTML = `<p class="muted">Select any pool row to inspect live Solana RPC authorities, Token-2022 extensions, CoinGecko holder distribution, and Jupiter route slippage.</p>`;
    $("detailFlags").innerHTML = "";
    $("detailLinks").innerHTML = "";
    return;
  }

  const { pool, tokenInfo, onchainMint, jupiter, risk } = item;
  $("detailTitle").textContent = pool.name;
  $("detailBadge").className = `badge ${risk.tier}`;
  $("detailBadge").textContent = `${risk.tier} (${risk.score}/100)`;
  $("radarMount").innerHTML = renderRadarSvg(pool, risk);

  const mintStatus = onchainMint && !onchainMint.error
    ? (onchainMint.mintAuthority ? "ACTIVE (!)" : "Revoked")
    : (tokenInfo?.mint_authority === "yes" ? "ACTIVE (CG)" : tokenInfo?.mint_authority === "no" ? "Revoked (CG)" : "Checking...");

  const freezeStatus = onchainMint && !onchainMint.error
    ? (onchainMint.freezeAuthority ? "ACTIVE (!)" : "Revoked")
    : (tokenInfo?.freeze_authority === "yes" ? "ACTIVE (CG)" : tokenInfo?.freeze_authority === "no" ? "Revoked (CG)" : "Checking...");

  const progLabel = onchainMint && !onchainMint.error
    ? (onchainMint.isToken2022 ? `Token-2022 (${onchainMint.extensions.join(", ") || "base"})` : "SPL Token")
    : (onchainMint?.error ? `RPC fallback` : "Pending RPC...");

  const top10Label = risk.signals.top10Pct != null
    ? `${risk.signals.top10Pct.toFixed(1)}% (${risk.signals.holderCount?.toLocaleString() || "?"} holders)`
    : "N/A";

  const jupLabel = jupiter?.routable
    ? `${jupiter.priceImpactPct != null ? jupiter.priceImpactPct.toFixed(2) + "%" : "OK"} (${jupiter.hops} hop${jupiter.hops === 1 ? "" : "s"})`
    : "Click row / N/A";

  $("detailMeta").innerHTML = `
    <div class="kv-grid">
      <div class="kv"><span>Base Mint</span><strong>${esc(pool.baseMint || "N/A")}</strong></div>
      <div class="kv"><span>Token Program</span><strong>${esc(progLabel)}</strong></div>
      <div class="kv"><span>Mint Authority</span><strong>${esc(mintStatus)}</strong></div>
      <div class="kv"><span>Freeze Authority</span><strong>${esc(freezeStatus)}</strong></div>
      <div class="kv"><span>Top-10 Concentration</span><strong>${esc(top10Label)}</strong></div>
      <div class="kv"><span>0.5 SOL Jup Impact</span><strong>${esc(jupLabel)}</strong></div>
      <div class="kv"><span>Reserve / FDV</span><strong>${esc(fmtUsd(pool.reserveUsd))} / ${esc(fmtUsd(pool.fdvUsd))}</strong></div>
      <div class="kv"><span>Agent Verdict</span><strong>${esc(risk.agentDecision)}</strong></div>
    </div>
  `;

  const flagHtml = [];
  if (risk.policyBreaches.length > 0) {
    flagHtml.push(`<div class="flag-item CRITICAL"><b>AGENT POLICY BLOCKS</b>${esc(risk.policyBreaches.join(" · "))}</div>`);
  }
  for (const f of risk.flags) {
    flagHtml.push(`<div class="flag-item ${esc(f.severity)}"><b>[${esc(f.severity)}] ${esc(f.id)} (-${f.penalty})</b>${esc(f.message)}</div>`);
  }
  if (flagHtml.length === 0) {
    flagHtml.push(`<div class="flag-item LOW"><b>ALL CHECKS CLEAN</b>No high-risk authorities, Token-2022 extensions, or microstructure anomalies detected.</div>`);
  }
  $("detailFlags").innerHTML = flagHtml.join("");

  const links = [];
  if (pool.baseMint) {
    links.push(`<a href="https://solscan.io/token/${esc(pool.baseMint)}" target="_blank" rel="noopener noreferrer">Solscan Mint</a>`);
  }
  if (pool.poolAddress && pool.poolAddress !== "direct-mint-only") {
    links.push(`<a href="https://www.geckoterminal.com/solana/pools/${esc(pool.poolAddress)}" target="_blank" rel="noopener noreferrer">GeckoTerminal Pool</a>`);
  }
  $("detailLinks").innerHTML = links.join("");
}

function renderAll() {
  readPolicyFromInputs();
  const evaluated = evaluateAll();

  $("statTotal").textContent = String(evaluated.length);
  $("statPass").textContent = String(evaluated.filter((x) => x.risk.agentDecision === "PASS_CANDIDATE").length);
  $("statWatch").textContent = String(evaluated.filter((x) => x.risk.agentDecision === "HOLD_WATCH").length);
  $("statReject").textContent = String(evaluated.filter((x) => x.risk.agentDecision === "REJECT_RISK").length);
  $("statRpc").textContent = String(evaluated.filter((x) => x.onchainMint && !x.onchainMint.error).length);

  const filtered = evaluated.filter(({ pool, risk }) => {
    if (state.filter === "pass") return risk.agentDecision === "PASS_CANDIDATE";
    if (state.filter === "risky") return risk.tier === "ELEVATED" || risk.tier === "CRITICAL";
    if (state.filter === "fresh") return pool.ageHours !== null && pool.ageHours < 24;
    return true;
  });

  const tbody = $("poolTableBody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No pools match current filter.</td></tr>`;
    renderDetail(null);
    return;
  }

  tbody.innerHTML = filtered.map(({ pool, risk, onchainMint }) => {
    const selected = pool.poolAddress === state.selectedPoolAddress ? "selected" : "";
    const ageTag = pool.ageHours !== null ? (pool.ageHours < 24 ? `${pool.ageHours.toFixed(1)}h` : `${Math.round(pool.ageHours / 24)}d`) : "--";
    const rpcBadge = onchainMint && !onchainMint.error ? (onchainMint.isToken2022 ? " · T22" : " · RPC") : "";
    return `
      <tr class="${selected}" data-pool="${esc(pool.poolAddress)}">
        <td>
          <div class="pool-name">${esc(pool.name)}</div>
          <div class="pool-sub">${esc(pool.dex)} · age ${esc(ageTag)}${esc(rpcBadge)}</div>
        </td>
        <td class="mono">${esc(fmtUsd(pool.reserveUsd))}</td>
        <td class="mono">${pool.fdvToLiq > 0 ? `${pool.fdvToLiq.toFixed(1)}x` : "--"}</td>
        <td class="mono">${esc(fmtUsd(pool.vol24hUsd))}</td>
        <td class="mono">${esc(fmtPct(pool.changeH1))} <span class="pool-sub">(${pool.buys1h}B/${pool.sells1h}S)</span></td>
        <td><span class="badge ${esc(risk.tier)}">${risk.score} ${esc(risk.tier)}</span></td>
        <td><span class="badge ${esc(risk.agentDecision)}">${esc(risk.agentDecision)}</span></td>
      </tr>
    `;
  }).join("");

  const active = filtered.find((x) => x.pool.poolAddress === state.selectedPoolAddress) || filtered[0];
  state.selectedPoolAddress = active.pool.poolAddress;
  renderDetail(active);
}

async function enrichMintOnDemand(mint) {
  if (!mint) return;
  const tasks = [];
  if (!state.rpcByMint.has(mint)) {
    tasks.push(
      inspectOnchainMint(mint, { customRpc: state.customRpc }).then((r) => {
        state.rpcByMint.set(mint, r);
      }),
    );
  }
  if (!state.tokenInfoByMint.has(mint)) {
    tasks.push(
      fetchTokenSecurityInfo(mint).then((info) => {
        if (info) state.tokenInfoByMint.set(mint, info);
      }),
    );
  }
  if (!state.jupByMint.has(mint)) {
    tasks.push(
      previewJupiterLiquidityImpact(mint).then((q) => {
        if (q) state.jupByMint.set(mint, q);
      }),
    );
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
    renderAll();
  }
}

async function loadPrices() {
  const res = await fetchBenchmarkPrices({ apiKey: state.apiKey, isPro: state.isPro });
  const d = res.data || {};
  const fmt = (id, label) => {
    const row = d[id];
    if (!row) return `${label}: --`;
    const p = row.usd >= 0.01 ? row.usd.toFixed(2) : row.usd.toExponential(2);
    const ch = row.usd_24h_change != null ? ` (${fmtPct(row.usd_24h_change)})` : "";
    return `${label}: $${p}${ch}`;
  };
  $("tickerStrip").innerHTML = [
    `<span class="ticker-pill">${esc(fmt("solana", "SOL"))}</span>`,
    `<span class="ticker-pill">${esc(fmt("jupiter-exchange-solana", "JUP"))}</span>`,
    `<span class="ticker-pill">${esc(fmt("bonk", "BONK"))}</span>`,
  ].join("");
}

async function loadFeed() {
  const banner = $("statusBanner");
  banner.classList.add("hidden");
  $("poolTableBody").innerHTML = `<tr><td colspan="7" class="empty-cell">Querying CoinGecko Solana pools &amp; live Solana RPC...</td></tr>`;

  await loadPrices();
  const { payload, live, warning } = await fetchSolanaPools(state.mode === "new" ? "new" : "trending");
  state.feedLive = live;
  $("feedDot").className = live ? "dot live" : "dot warn";

  if (!live) {
    banner.textContent = `SNAPSHOT MODE: Upstream CoinGecko/GeckoTerminal rate limit (${warning || "HTTP 429"}). Displaying cached snapshot while live Solana RPC verification stays active.`;
    banner.classList.remove("hidden");
  }

  const inc = buildIncludedMap(payload);
  state.pools = (payload?.data || []).slice(0, 15).map((p) => normalizePool(p, inc));
  state.selectedPoolAddress = state.pools[0]?.poolAddress || null;
  renderAll();

  // Proactively verify top 4 pools via live Solana Mainnet RPC in parallel
  const topMints = [...new Set(state.pools.slice(0, 4).map((p) => p.baseMint).filter(Boolean))];
  await Promise.all(topMints.map((m) => enrichMintOnDemand(m)));
}

async function inspectCustomMint(mintRaw) {
  const mint = (mintRaw || "").trim();
  if (!mint) return;
  $("poolTableBody").innerHTML = `<tr><td colspan="7" class="empty-cell">Auditing ${esc(mint)} on CoinGecko &amp; Solana RPC...</td></tr>`;

  const [{ tokenInfo, poolsPayload, live }, onchainMint, jup] = await Promise.all([
    fetchTokenPoolsAndInfo(mint),
    inspectOnchainMint(mint, { customRpc: state.customRpc }),
    previewJupiterLiquidityImpact(mint),
  ]);

  if (tokenInfo) state.tokenInfoByMint.set(mint, tokenInfo);
  if (onchainMint) state.rpcByMint.set(mint, onchainMint);
  if (jup) state.jupByMint.set(mint, jup);

  state.feedLive = live;
  const inc = buildIncludedMap(poolsPayload);
  let pools = (poolsPayload?.data || []).slice(0, 10).map((p) => normalizePool(p, inc));
  if (pools.length === 0) {
    pools = [{
      poolAddress: "direct-mint-only",
      name: `${tokenInfo?.symbol || onchainMint?.decimals || "MINT"} (Direct RPC Audit)`,
      dex: "Solana Mainnet",
      baseMint: mint,
      quoteMint: "",
      baseSymbol: tokenInfo?.symbol || "TOKEN",
      baseName: tokenInfo?.name || mint.slice(0, 8),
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
  state.pools = pools;
  state.selectedPoolAddress = pools[0].poolAddress;
  renderAll();
}

function wireEvents() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.mode;
      $("mintSearchBar").classList.toggle("hidden", state.mode !== "mint");
      if (state.mode !== "mint") {
        loadFeed();
      }
    });
  });

  document.querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.filter = btn.dataset.filter;
      renderAll();
    });
  });

  $("poolTableBody").addEventListener("click", (ev) => {
    const tr = ev.target.closest("tr[data-pool]");
    if (!tr) return;
    state.selectedPoolAddress = tr.dataset.pool;
    const hit = state.pools.find((p) => p.poolAddress === state.selectedPoolAddress);
    renderAll();
    if (hit?.baseMint) enrichMintOnDemand(hit.baseMint);
  });

  $("refreshBtn").addEventListener("click", () => {
    if (state.mode === "mint" && $("mintInput").value.trim()) {
      inspectCustomMint($("mintInput").value);
    } else {
      loadFeed();
    }
  });

  $("inspectMintBtn").addEventListener("click", () => inspectCustomMint($("mintInput").value));
  document.querySelectorAll(".quick-mint").forEach((b) => {
    b.addEventListener("click", () => {
      $("mintInput").value = b.dataset.mint;
      inspectCustomMint(b.dataset.mint);
    });
  });

  ["polMinLiq", "polMaxFdv", "polMaxTop10", "polMinAge", "polMintRevoked", "polFreezeRevoked", "polBlockPermDel"].forEach((id) => {
    $(id).addEventListener("input", renderAll);
    $(id).addEventListener("change", renderAll);
  });

  $("exportBtn").addEventListener("click", () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      attribution: "Data by CoinGecko API",
      mode: state.mode,
      policy: state.policy,
      results: evaluateAll(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `tailguard-solana-audit-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("openSettingsBtn").addEventListener("click", () => $("settingsModal").classList.remove("hidden"));
  $("closeSettingsBtn").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
  $("saveSettingsBtn").addEventListener("click", () => {
    state.apiKey = $("cfgCgKey").value.trim();
    state.isPro = $("cfgCgPro").checked;
    state.customRpc = $("cfgRpcUrl").value.trim();
    $("settingsModal").classList.add("hidden");
    loadFeed();
  });
}

wireEvents();
loadFeed();
