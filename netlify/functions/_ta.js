// Technical Analysis & Bitkub API Utilities (Zero external dependencies, Node 18+ native fetch)

const BITKUB_BASE = "https://api.bitkub.com";
const STABLECOINS = new Set(["USDT", "USDC", "DAI", "FDUSD", "TUSD", "BUSD", "PYUSD"]);

async function fetchJsonWithTimeout(url, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "Accept": "application/json",
        "User-Agent": "BitkubQuantAnalytics/1.0"
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeSymbol(rawSymbol) {
  if (!rawSymbol) return null;
  const s = String(rawSymbol).toUpperCase().trim();
  // Format 1: THB_BTC (v1 style)
  if (s.startsWith("THB_")) {
    const coin = s.slice(4);
    return { coin, tvSymbol: `${coin}_THB`, pairLabel: `${coin}/THB`, v1Symbol: s };
  }
  // Format 2: BTC_THB (v3 / TradingView style)
  if (s.endsWith("_THB")) {
    const coin = s.slice(0, -4);
    return { coin, tvSymbol: s, pairLabel: `${coin}/THB`, v1Symbol: `THB_${coin}` };
  }
  // Format 3: BTC/THB
  if (s.endsWith("/THB")) {
    const coin = s.slice(0, -4);
    return { coin, tvSymbol: `${coin}_THB`, pairLabel: s, v1Symbol: `THB_${coin}` };
  }
  // Format 4: just coin name e.g. OP
  return { coin: s, tvSymbol: `${s}_THB`, pairLabel: `${s}/THB`, v1Symbol: `THB_${s}` };
}

async function fetchAllTickers() {
  // Try v3 first, fallback to v1
  let rawData = null;
  let sourceVersion = "v3";
  try {
    rawData = await fetchJsonWithTimeout(`${BITKUB_BASE}/api/v3/market/ticker`, 6500);
  } catch (err) {
    sourceVersion = "v1";
    rawData = await fetchJsonWithTimeout(`${BITKUB_BASE}/api/market/ticker`, 6500);
  }

  const list = [];

  if (Array.isArray(rawData)) {
    // v3 array format: [{ symbol: "BTC_THB", last: "...", lowest_ask: "...", ... }]
    for (const item of rawData) {
      const sym = normalizeSymbol(item.symbol);
      if (!sym) continue;
      const last = parseFloat(item.last ?? 0);
      const lowestAsk = parseFloat(item.lowest_ask ?? item.lowestAsk ?? 0);
      const highestBid = parseFloat(item.highest_bid ?? item.highestBid ?? 0);
      const percentChange = parseFloat(item.percent_change ?? item.percentChange ?? 0);
      const baseVolume = parseFloat(item.base_volume ?? item.baseVolume ?? 0);
      const quoteVolume = parseFloat(item.quote_volume ?? item.quoteVolume ?? 0);
      const high24hr = parseFloat(item.high_24_hr ?? item.high24hr ?? last);
      const low24hr = parseFloat(item.low_24_hr ?? item.low24hr ?? last);
      const isFrozen = Number(item.is_frozen ?? item.isFrozen ?? 0);

      if (!last || last <= 0 || isFrozen === 1) continue;
      const thbVolume = quoteVolume > 0 ? quoteVolume : baseVolume * last;
      const spreadPct =
        lowestAsk > 0 && highestBid > 0 && last > 0
          ? ((lowestAsk - highestBid) / last) * 100
          : 0;

      list.push({
        ...sym,
        last,
        lowestAsk,
        highestBid,
        percentChange: Number.isFinite(percentChange) ? percentChange : 0,
        baseVolume,
        thbVolume,
        high24hr,
        low24hr,
        spreadPct: Math.max(0, Number.isFinite(spreadPct) ? spreadPct : 0),
        isStablecoin: STABLECOINS.has(sym.coin)
      });
    }
  } else if (rawData && typeof rawData === "object") {
    // v1 object format: { "THB_BTC": { last, lowestAsk, ... } }
    for (const [key, item] of Object.entries(rawData)) {
      if (!item || typeof item !== "object") continue;
      const sym = normalizeSymbol(key);
      if (!sym) continue;
      const last = parseFloat(item.last ?? 0);
      const lowestAsk = parseFloat(item.lowestAsk ?? item.lowest_ask ?? 0);
      const highestBid = parseFloat(item.highestBid ?? item.highest_bid ?? 0);
      const percentChange = parseFloat(item.percentChange ?? item.percent_change ?? 0);
      const baseVolume = parseFloat(item.baseVolume ?? item.base_volume ?? 0);
      const quoteVolume = parseFloat(item.quoteVolume ?? item.quote_volume ?? 0);
      const high24hr = parseFloat(item.high24hr ?? item.high_24_hr ?? last);
      const low24hr = parseFloat(item.low24hr ?? item.low_24_hr ?? last);
      const isFrozen = Number(item.isFrozen ?? item.is_frozen ?? 0);

      if (!last || last <= 0 || isFrozen === 1) continue;
      const thbVolume = quoteVolume > 0 ? quoteVolume : baseVolume * last;
      const spreadPct =
        lowestAsk > 0 && highestBid > 0 && last > 0
          ? ((lowestAsk - highestBid) / last) * 100
          : 0;

      list.push({
        ...sym,
        last,
        lowestAsk,
        highestBid,
        percentChange: Number.isFinite(percentChange) ? percentChange : 0,
        baseVolume,
        thbVolume,
        high24hr,
        low24hr,
        spreadPct: Math.max(0, Number.isFinite(spreadPct) ? spreadPct : 0),
        isStablecoin: STABLECOINS.has(sym.coin)
      });
    }
  }

  return { tickers: list, sourceVersion };
}

async function fetchCandles(tvSymbol, resolution, lookbackSeconds) {
  const to = Math.floor(Date.now() / 1000);
  const from = to - lookbackSeconds;
  const url = `${BITKUB_BASE}/tradingview/history?symbol=${encodeURIComponent(tvSymbol)}&resolution=${encodeURIComponent(resolution)}&from=${from}&to=${to}`;
  const data = await fetchJsonWithTimeout(url, 6000);

  if (!data || data.s !== "ok" || !Array.isArray(data.c) || data.c.length === 0) {
    return [];
  }

  const candles = [];
  for (let i = 0; i < data.c.length; i++) {
    candles.push({
      t: Number(data.t[i]),
      o: Number(data.o[i]),
      h: Number(data.h[i]),
      l: Number(data.l[i]),
      c: Number(data.c[i]),
      v: Number(data.v[i] ?? 0)
    });
  }
  return candles;
}

function calcEMA(values, period) {
  if (!values || values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array(values.length).fill(null);
  if (values.length < period) {
    // Fallback progressive EMA if short series
    let ema = values[0];
    for (let i = 0; i < values.length; i++) {
      ema = i === 0 ? values[0] : values[i] * k + ema * (1 - k);
      out[i] = ema;
    }
    return out;
  }
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcRSI(closes, period = 14) {
  if (!closes || closes.length < 2) return [];
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) {
    return out;
  }
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcATR(candles, period = 14) {
  if (!candles || candles.length < 2) return 0;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const h = candles[i].h;
    const l = candles[i].l;
    const pc = candles[i - 1].c;
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  if (trs.length === 0) return 0;
  const slice = trs.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function classifyZone(ret7d, ret24h, rsi1h) {
  // 5-Zone Classification matching the PVD Analytics Scatter Plot logic adapted to Crypto
  // 1. เด่น (strong): 7D > 2% และ 24H > 1.5% (แข็งแกร่งทั้งภาพสัปดาห์และวันนี้)
  // 2. มั่นคง (steady): 7D >= 0% และ 24H อยู่ระหว่าง -1.5% ถึง 1.5% (ทรงตัวในกรอบขาขึ้น)
  // 3. ฟื้นตัว (recovery): 7D < 0% แต่ 24H > 1% (ระยะสัปดาห์ติดลบแต่เริ่มกลับตัวระยะสั้น)
  // 4. ย่อตัว (pullback): 7D > 2% แต่ 24H < -1.5% (เทรนด์หลักขึ้นแต่ย่อพักตัว น่าหาจุดรับ)
  // 5. อ่อนแอ (weak): 7D <= 0% และ 24H <= 1% (อ่อนแอทั้งระยะกลางและสั้น)
  if (ret7d >= 1.5 && ret24h >= 1.5) {
    return {
      zone: "strong",
      label: "เด่น (น่าลงทุน)",
      color: "#10B981",
      shortAdvice: rsi1h > 72 ? "โมเมนตัมแรงแต่ RSI สูง ระวังไล่ราคา รอย่อค่อยรับ" : "แข็งแกร่งทั้งสัปดาห์และวันนี้ เหมาะเทรดตามเทรนด์"
    };
  }
  if (ret7d >= 1.5 && ret24h <= -1.5) {
    return {
      zone: "pullback",
      label: "ย่อตัว (ทยอยสะสม)",
      color: "#8B5CF6",
      shortAdvice: "ภาพ 7 วันยังบวกแต่วันนี้ย่อพักตัว เหมาะรอรับตามแนวรับ"
    };
  }
  if (ret7d >= 0 && ret24h > -1.5 && ret24h < 1.5) {
    return {
      zone: "steady",
      label: "มั่นคง (ถือต่อ)",
      color: "#0EA5E9",
      shortAdvice: "ราคาทรงตัวในโซนบวก ไม่ผันผวนแรง เหมาะถือรันเทรนด์หรือรอเบรก"
    };
  }
  if (ret7d < 0 && ret24h >= 1.0) {
    return {
      zone: "recovery",
      label: "ฟื้นตัว (ติดตาม)",
      color: "#F59E0B",
      shortAdvice: "เริ่มมีแรงซื้อกลับระยะสั้น รอคอนเฟิร์มยืนเหนือ EMA20"
    };
  }
  return {
    zone: "weak",
    label: "อ่อนแอ (หลีกเลี่ยง)",
    color: "#F43F5E",
    shortAdvice: "แรงขายคุมตลาดทั้ง 7 วันและ 24 ชม. ควรหลีกเลี่ยงหรือรอสัญญาณกลับตัวชัด"
  };
}

function analyzeTimeframe(candles, tfLabel) {
  if (!candles || candles.length < 5) {
    return {
      tf: tfLabel,
      available: false,
      trend: "NEUTRAL",
      score: 50,
      rsi: 50,
      ema20: 0,
      ema50: 0,
      atr: 0,
      atrPct: 0,
      support: 0,
      resistance: 0,
      candles: [],
      ema20Series: [],
      ema50Series: [],
      rsiSeries: []
    };
  }

  const closes = candles.map((c) => c.c);
  const ema20Series = calcEMA(closes, 20);
  const ema50Series = calcEMA(closes, 50);
  const rsiSeries = calcRSI(closes, 14);

  const lastCandle = candles[candles.length - 1];
  const lastPrice = lastCandle.c;
  const ema20 = ema20Series[ema20Series.length - 1] ?? lastPrice;
  const ema50 = ema50Series[ema50Series.length - 1] ?? lastPrice;
  const rsi = rsiSeries[rsiSeries.length - 1] ?? 50;
  const atr = calcATR(candles, 14);
  const atrPct = lastPrice > 0 ? (atr / lastPrice) * 100 : 0;

  // Recent 24-bar support & resistance
  const recent = candles.slice(-24);
  const support = Math.min(...recent.map((c) => c.l));
  const resistance = Math.max(...recent.map((c) => c.h));

  // Compute directional score (0 to 100)
  let score = 50;
  if (lastPrice > ema20) score += 16;
  else score -= 16;

  if (ema20 > ema50) score += 14;
  else score -= 14;

  if (rsi >= 52 && rsi <= 68) score += 14;
  else if (rsi > 68 && rsi <= 76) score += 6; // strong but getting overbought
  else if (rsi > 76) score -= 4; // overheated risk
  else if (rsi >= 35 && rsi < 48) score -= 10;
  else if (rsi < 35) score -= 14;

  // Short-term candle slope (last 5 bars)
  const prev5 = candles[Math.max(0, candles.length - 6)].c;
  if (prev5 > 0) {
    const slope = ((lastPrice - prev5) / prev5) * 100;
    score += Math.max(-10, Math.min(10, slope * 2.5));
  }

  score = Math.round(Math.max(5, Math.min(98, score)));

  let trend = "NEUTRAL";
  if (score >= 62) trend = "BULLISH";
  else if (score <= 42) trend = "BEARISH";

  // Keep last 60 points for compact frontend payload
  const sliceCount = 60;
  const startIdx = Math.max(0, candles.length - sliceCount);

  return {
    tf: tfLabel,
    available: true,
    trend,
    score,
    lastPrice,
    ema20,
    ema50,
    rsi: Number(rsi.toFixed(1)),
    atr,
    atrPct: Number(atrPct.toFixed(2)),
    support,
    resistance,
    candles: candles.slice(startIdx),
    ema20Series: ema20Series.slice(startIdx),
    ema50Series: ema50Series.slice(startIdx),
    rsiSeries: rsiSeries.slice(startIdx)
  };
}

module.exports = {
  fetchAllTickers,
  fetchCandles,
  normalizeSymbol,
  calcEMA,
  calcRSI,
  classifyZone,
  analyzeTimeframe
};
