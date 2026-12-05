// Offline / rate-limit fallback snapshot matching CoinGecko + GeckoTerminal schemas (Data by CoinGecko API).
// Activated ONLY when live upstream APIs are offline or temporarily rate-limited (HTTP 429).

export const FALLBACK_PRICES = {
  solana: { usd: 57.01, usd_24h_change: -15.81 },
  "jupiter-exchange-solana": { usd: 0.1907, usd_24h_change: -17.90 },
  bonk: { usd: 0.00000174, usd_24h_change: -13.97 },
};

export const FALLBACK_POOLS_PAYLOAD = {
  data: [
    {
      id: "solana_cb4GFRgEitfu5qtxfRMiqzsaVPwgbD3HEor4cs2jFpn",
      type: "pool",
      attributes: {
        address: "cb4GFRgEitfu5qtxfRMiqzsaVPwgbD3HEor4cs2jFpn",
        name: "QI / SOL",
        base_token_price_usd: "0.00070307",
        fdv_usd: "669750.77",
        market_cap_usd: "669750.77",
        reserve_in_usd: "118420.50",
        pool_created_at: "2026-10-09T04:48:07Z",
        price_change_percentage: { m5: "0.233", h1: "9.814", h24: "-51.535" },
        volume_usd: { h24: "482910.40" },
        transactions: { h1: { buys: 177, sells: 272, buyers: 108, sellers: 187 } },
      },
      relationships: {
        base_token: { data: { id: "solana_8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ", type: "token" } },
        quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
        dex: { data: { id: "raydium", type: "dex" } },
      },
    },
    {
      id: "solana_8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
      type: "pool",
      attributes: {
        address: "8sLbNZoA1cfnvMJLPfp98ZLAnFSYCFApfJKMbiXNLwxj",
        name: "SOL / USDC",
        base_token_price_usd: "57.01",
        fdv_usd: "33400000000",
        market_cap_usd: "27200000000",
        reserve_in_usd: "18450000.00",
        pool_created_at: "2023-08-01T00:00:00Z",
        price_change_percentage: { m5: "-0.12", h1: "-0.85", h24: "-15.81" },
        volume_usd: { h24: "42150000.00" },
        transactions: { h1: { buys: 1940, sells: 2015, buyers: 810, sellers: 842 } },
      },
      relationships: {
        base_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
        quote_token: { data: { id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", type: "token" } },
        dex: { data: { id: "raydium-clmm", type: "dex" } },
      },
    },
    {
      id: "solana_3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF",
      type: "pool",
      attributes: {
        address: "3nMFwZXwY1s1M5s8vYAHqd4wGs4iSxXE4LRoUMMYqEgF",
        name: "BONK / SOL",
        base_token_price_usd: "0.00000174",
        fdv_usd: "154000000",
        market_cap_usd: "132000000",
        reserve_in_usd: "2150000.00",
        pool_created_at: "2024-01-12T00:00:00Z",
        price_change_percentage: { m5: "0.41", h1: "1.95", h24: "-13.97" },
        volume_usd: { h24: "4980000.00" },
        transactions: { h1: { buys: 612, sells: 589, buyers: 320, sellers: 298 } },
      },
      relationships: {
        base_token: { data: { id: "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", type: "token" } },
        quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
        dex: { data: { id: "orca", type: "dex" } },
      },
    },
    {
      id: "solana_2b1kPYUSD9s4PoolDemoFallbackSnapshotOnly001",
      type: "pool",
      attributes: {
        address: "9xPYUSDFallbackPoolDemo0000000000000000000001",
        name: "PYUSD / USDC",
        base_token_price_usd: "0.9998",
        fdv_usd: "420000000",
        market_cap_usd: "420000000",
        reserve_in_usd: "8900000.00",
        pool_created_at: "2024-06-15T00:00:00Z",
        price_change_percentage: { m5: "0.01", h1: "0.02", h24: "-0.01" },
        volume_usd: { h24: "6200000.00" },
        transactions: { h1: { buys: 210, sells: 195, buyers: 120, sellers: 112 } },
      },
      relationships: {
        base_token: { data: { id: "solana_2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", type: "token" } },
        quote_token: { data: { id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", type: "token" } },
        dex: { data: { id: "orca", type: "dex" } },
      },
    },
  ],
  included: [
    {
      id: "solana_8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ",
      type: "token",
      attributes: { address: "8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ", name: "Quantum Inu", symbol: "QI", decimals: 6 },
    },
    {
      id: "solana_So11111111111111111111111111111111111111112",
      type: "token",
      attributes: { address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL", decimals: 9 },
    },
    {
      id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      type: "token",
      attributes: { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", name: "USD Coin", symbol: "USDC", decimals: 6 },
    },
    {
      id: "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
      type: "token",
      attributes: { address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", name: "Bonk", symbol: "BONK", decimals: 5 },
    },
    {
      id: "solana_2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
      type: "token",
      attributes: { address: "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", name: "PayPal USD", symbol: "PYUSD", decimals: 6 },
    },
    { id: "raydium", type: "dex", attributes: { name: "Raydium" } },
    { id: "raydium-clmm", type: "dex", attributes: { name: "Raydium CLMM" } },
    { id: "orca", type: "dex", attributes: { name: "Orca" } },
  ],
};
