const {
  fetchAllThbTickers,
  fetchCandles,
  calcEMA,
  calcRSI,
  calcATR,
  classifyZone
} = require("./_ta");

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, s-maxage=25, stale-while-revalidate=50"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const startedAt = Date.now();
  try {
    const qs = event.queryStringParameters || {};
    const minVol = Math.max(0, Number(qs.minVol ?? 2500000)); // default 2.5M THB
    const maxSpread = Math.max(0.1, Number(qs.maxSpread ?? 1.5)); // default 1.5%
    const hideStable = qs.hideStable !== "false";
    const limit = Math.min(24, Math.max(8, Number(qs.limit ?? 18)));
    const pinRaw = (qs.pin || "").toUpperCase().split(",").map((s) => s.trim()).filter(Boolean);
    const pinSet = new Set(pinRaw);

    const { tickers, sourceVersion } = await fetchAllThbTickers();

    // Base eligible pool (strict THB only, non-frozen)
    const eligible = tickers.filter((t) => (!hideStable || !t.isStablecoin));

    // Liquid candidates passing volume & spread
    const liquidPool = eligible.filter((t) => t.thbVolume >= minVol && t.spreadPct <= maxSpread);

    // Blend 3 smart buckets so dashboard doesn't show only BTC/ETH/SOL:
    // 1) Pinned user coins
    // 2) Top volume coins (liquidity leaders)
    // 3) Top 24h momentum movers from liquidPool (short-term active coins)
    const candidateMap = new Map();

    // 1. Pinned coins first
    for (const t of eligible) {
      if (pinSet.has(t.coin)) candidateMap.set(t.coin, t);
    }

    // 2. Top by 24h THB Volume
    const byVol = [...(liquidPool.length >= 10 ? liquidPool : eligible)].sort((a, b) => b.thbVolume - a.thbVolume);
    for (const t of byVol.slice(0, Math.ceil(limit * 0.65))) {
      candidateMap.set(t.coin, t);
    }

    // 3. Top active movers (positive momentum & intraday range) from liquid pool
    const byMover = [...(liquidPool.length >= 10 ? liquidPool : eligible)].sort(
      (a, b) => (b.percentChange + b.range24hPct * 0.35) - (a.percentChange + a.range24hPct * 0.35)
    );
    for (const t of byMover) {
      if (candidateMap.size >= limit + 4) break;
      candidateMap.set(t.coin, t);
    }

    // Fill remainder by volume if needed
    for (const t of byVol) {
      if (candidateMap.size >= limit + 4) break;
      candidateMap.set(t.coin, t);
    }

    const candidates = Array.from(candidateMap.values()).slice(0, 26);

    // Fetch 10 days of 1H candles concurrently
    const LOOKBACK_10D = 10 * 24 * 60 * 60;
    const candleResults = await Promise.allSettled(
      candidates.map((t) => fetchCandles(t.tvSymbol, "60", LOOKBACK_10D))
    );

    const coins = [];

    for (let idx = 0; idx < candidates.length; idx++) {
      const ticker = candidates[idx];
      const res = candleResults[idx];
      const candles = res.status === "fulfilled" ? res.value : [];

      // Skip coins with missing candle data (prevents bogus 50/100 scores in Top 8!)
      if (candles.length < 12 && !pinSet.has(ticker.coin)) continue;

      let ret7d = ticker.percentChange;
      let rsi1h = 50;
      let macroScore = 50;
      let shortScore = 50;
      let ema20 = ticker.last;
      let ema50 = ticker.last;
      let atr1hPct = 1.5;

      if (candles.length >= 12) {
        const closes = candles.map((c) => c.c);
        const lastClose = closes[closes.length - 1];
        const idx7d = Math.max(0, closes.length - 168);
        const close7dAgo = closes[idx7d];
        if (close7dAgo > 0) {
          ret7d = ((lastClose - close7dAgo) / close7dAgo) * 100;
        }

        const ema20Arr = calcEMA(closes, 20);
        const ema50Arr = calcEMA(closes, 50);
        const ema120Arr = calcEMA(closes, Math.min(120, closes.length));
        const rsiArr = calcRSI(closes, 14);
        const atr1h = calcATR(candles, 14);

        ema20 = ema20Arr[ema20Arr.length - 1] ?? lastClose;
        ema50 = ema50Arr[ema50Arr.length - 1] ?? lastClose;
        const ema120 = ema120Arr[ema120Arr.length - 1] ?? lastClose;
        rsi1h = rsiArr[rsiArr.length - 1] ?? 50;
        atr1hPct = lastClose > 0 ? (atr1h / lastClose) * 100 : 1.5;

        // Short-term score (1H structure)
        let sScore = 50;
        if (lastClose > ema20) sScore += 16; else sScore -= 16;
        if (ema20 > ema50) sScore += 12; else sScore -= 12;
        if (rsi1h >= 48 && rsi1h <= 68) sScore += 14;
        else if (rsi1h > 68 && rsi1h <= 76) sScore += 5;
        else if (rsi1h > 76) sScore -= 6;
        else if (rsi1h < 38) sScore -= 12;
        sScore += Math.max(-10, Math.min(10, ticker.percentChange * 1.4));
        shortScore = Math.round(Math.max(5, Math.min(98, sScore)));

        // Macro score (7D structure)
        let mScore = 50;
        if (lastClose > ema120) mScore += 18; else mScore -= 18;
        if (ema50 > ema120) mScore += 12; else mScore -= 12;
        mScore += Math.max(-20, Math.min(20, ret7d * 1.2));
        macroScore = Math.round(Math.max(5, Math.min(98, mScore)));
      }

      // Dedicated Short-Term Trading Suitability Score (0-100)
      // Rewards: tight spread, strong liquidity, healthy momentum, tradable volatility (ATR > spread + fee)
      let scalpScore = shortScore * 0.55 + macroScore * 0.20;
      if (ticker.spreadPct <= 0.25) scalpScore += 15;
      else if (ticker.spreadPct <= 0.55) scalpScore += 8;
      else if (ticker.spreadPct > 1.0) scalpScore -= 16;

      if (ticker.thbVolume >= 20000000) scalpScore += 10;
      else if (ticker.thbVolume >= 5000000) scalpScore += 5;
      else if (ticker.thbVolume < 2000000) scalpScore -= 10;

      // Volatility must comfortably exceed round-trip fee + spread for scalping
      const costFloor = 0.535 + ticker.spreadPct;
      if (atr1hPct > costFloor * 1.2 && atr1hPct < 5.0) scalpScore += 6;
      else if (atr1hPct < costFloor * 0.7) scalpScore -= 8;

      scalpScore = Math.round(Math.max(5, Math.min(99, scalpScore)));

      const isShortTermReady =
        ticker.spreadPct <= 0.8 &&
        ticker.thbVolume >= Math.min(minVol, 3000000) &&
        scalpScore >= 60;

      const zoneInfo = classifyZone(ret7d, ticker.percentChange, rsi1h);
      const compositeScore = Math.round(macroScore * 0.52 + shortScore * 0.48);

      coins.push({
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
        atr1hPct: Number(atr1hPct.toFixed(2)),
        rsi1h: Number(rsi1h.toFixed(1)),
        ema20,
        ema50,
        macroScore,
        shortScore,
        compositeScore,
        scalpScore,
        isShortTermReady,
        ...zoneInfo
      });
    }

    coins.sort((a, b) => b.compositeScore - a.compositeScore);
    const finalCoins = coins.slice(0, limit);

    // Full directory of ALL Bitkub THB-only coins sorted by volume
    const allPairs = [...tickers]
      .sort((a, b) => b.thbVolume - a.thbVolume)
      .map((t) => ({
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
        source: `Bitkub Public API (${sourceVersion} · THB-Only)`,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        totalMarketPairs: tickers.length,
        filterApplied: { minVol, maxSpread, hideStable, limit },
        coins: finalCoins,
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
