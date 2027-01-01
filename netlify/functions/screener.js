const {
  fetchAllTickers,
  fetchCandles,
  calcEMA,
  calcRSI,
  classifyZone
} = require("./_ta");

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const startedAt = Date.now();
  try {
    const qs = event.queryStringParameters || {};
    const minVol = Math.max(0, Number(qs.minVol ?? 3000000)); // default 3M THB
    const maxSpread = Math.max(0.1, Number(qs.maxSpread ?? 1.2)); // default 1.2%
    const hideStable = qs.hideStable !== "false";
    const limit = Math.min(20, Math.max(5, Number(qs.limit ?? 15)));
    const pinRaw = (qs.pin || "").toUpperCase().split(",").map((s) => s.trim()).filter(Boolean);
    const pinSet = new Set(pinRaw);

    const { tickers, sourceVersion } = await fetchAllTickers();

    // Sort all tickers by 24h THB Volume descending
    tickers.sort((a, b) => b.thbVolume - a.thbVolume);

    // Filter liquid candidates for Screener
    const filtered = tickers.filter((t) => {
      if (pinSet.has(t.coin)) return true;
      if (hideStable && t.isStablecoin) return false;
      if (t.thbVolume < minVol) return false;
      if (t.spreadPct > maxSpread) return false;
      return true;
    });

    // If strict filter yields fewer than 8 coins, relax volume threshold automatically so dashboard is never empty
    let selected = filtered.slice(0, limit);
    let relaxedFilter = false;
    if (selected.length < 8) {
      relaxedFilter = true;
      selected = tickers
        .filter((t) => (!hideStable || !t.isStablecoin))
        .slice(0, limit);
    }

    // Fetch 10 days of 1H candles (1 call per coin -> computes 7D return, 1H RSI, 1H EMA20/50, momentum scores)
    const LOOKBACK_10D = 10 * 24 * 60 * 60;
    const candleResults = await Promise.allSettled(
      selected.map((t) => fetchCandles(t.tvSymbol, "60", LOOKBACK_10D))
    );

    const coins = selected.map((ticker, idx) => {
      const res = candleResults[idx];
      const candles = res.status === "fulfilled" ? res.value : [];

      let ret7d = ticker.percentChange * 1.5; // fallback if history unavailable
      let rsi1h = 50;
      let macroScore = 50; // 7D / 1D-equivalent trend score (-100 to +100 or 0-100)
      let shortScore = 50; // 1H momentum score (0-100)
      let ema20 = ticker.last;
      let ema50 = ticker.last;

      if (candles.length >= 24) {
        const closes = candles.map((c) => c.c);
        const lastClose = closes[closes.length - 1];
        // 7 days ago = ~168 hourly bars ago
        const idx7d = Math.max(0, closes.length - 168);
        const close7dAgo = closes[idx7d];
        if (close7dAgo > 0) {
          ret7d = ((lastClose - close7dAgo) / close7dAgo) * 100;
        }

        const ema20Arr = calcEMA(closes, 20);
        const ema50Arr = calcEMA(closes, 50);
        const ema120Arr = calcEMA(closes, Math.min(120, closes.length));
        const rsiArr = calcRSI(closes, 14);

        ema20 = ema20Arr[ema20Arr.length - 1] ?? lastClose;
        ema50 = ema50Arr[ema50Arr.length - 1] ?? lastClose;
        const ema120 = ema120Arr[ema120Arr.length - 1] ?? lastClose;
        rsi1h = rsiArr[rsiArr.length - 1] ?? 50;

        // Short-term score (1H)
        let sScore = 50;
        if (lastClose > ema20) sScore += 15; else sScore -= 15;
        if (ema20 > ema50) sScore += 12; else sScore -= 12;
        if (rsi1h >= 50 && rsi1h <= 70) sScore += 15;
        else if (rsi1h > 70) sScore += 5;
        else if (rsi1h < 40) sScore -= 15;
        sScore += Math.max(-10, Math.min(10, ticker.percentChange * 1.5));
        shortScore = Math.round(Math.max(5, Math.min(98, sScore)));

        // Macro score (5D-10D trend)
        let mScore = 50;
        if (lastClose > ema120) mScore += 18; else mScore -= 18;
        if (ema50 > ema120) mScore += 12; else mScore -= 12;
        mScore += Math.max(-20, Math.min(20, ret7d * 1.2));
        macroScore = Math.round(Math.max(5, Math.min(98, mScore)));
      }

      const zoneInfo = classifyZone(ret7d, ticker.percentChange, rsi1h);
      const compositeScore = Math.round(macroScore * 0.55 + shortScore * 0.45);

      return {
        coin: ticker.coin,
        tvSymbol: ticker.tvSymbol,
        pairLabel: ticker.pairLabel,
        last: ticker.last,
        percentChange24h: Number(ticker.percentChange.toFixed(2)),
        ret7d: Number(ret7d.toFixed(2)),
        thbVolume: Math.round(ticker.thbVolume),
        spreadPct: Number(ticker.spreadPct.toFixed(3)),
        high24hr: ticker.high24hr,
        low24hr: ticker.low24hr,
        rsi1h: Number(rsi1h.toFixed(1)),
        ema20,
        ema50,
        macroScore,
        shortScore,
        compositeScore,
        ...zoneInfo
      };
    });

    // Sort coins by compositeScore descending for display
    coins.sort((a, b) => b.compositeScore - a.compositeScore);

    // Lightweight directory of ALL Bitkub THB coins for search dropdown
    const allPairs = tickers.map((t) => ({
      coin: t.coin,
      tvSymbol: t.tvSymbol,
      pairLabel: t.pairLabel,
      last: t.last,
      percentChange24h: Number(t.percentChange.toFixed(2)),
      thbVolume: Math.round(t.thbVolume)
    }));

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        source: `Bitkub Public API (${sourceVersion})`,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        totalMarketPairs: tickers.length,
        filterApplied: { minVol, maxSpread, hideStable, limit, relaxedFilter },
        coins,
        allPairs
      })
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        ok: false,
        error: error.message || "Failed to fetch Bitkub screener data"
      })
    };
  }
};
