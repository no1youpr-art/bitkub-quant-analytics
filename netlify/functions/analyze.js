const {
  fetchAllTickers,
  fetchCandles,
  normalizeSymbol,
  analyzeTimeframe,
  classifyZone
} = require("./_ta");

exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30"
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers, body: "" };
  }

  const startedAt = Date.now();
  try {
    const qs = event.queryStringParameters || {};
    const rawSymbol = qs.symbol || "BTC_THB";
    const sym = normalizeSymbol(rawSymbol);
    if (!sym) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ ok: false, error: "Invalid symbol" })
      };
    }

    // Fetch live ticker + 4 timeframes (15m, 30m, 1H, 1D) concurrently
    const [tickerRes, c15, c30, c60, c1D] = await Promise.all([
      fetchAllTickers(),
      fetchCandles(sym.tvSymbol, "15", 3 * 24 * 3600).catch(() => []),
      fetchCandles(sym.tvSymbol, "30", 5 * 24 * 3600).catch(() => []),
      fetchCandles(sym.tvSymbol, "60", 10 * 24 * 3600).catch(() => []),
      fetchCandles(sym.tvSymbol, "1D", 120 * 24 * 3600).catch(() => [])
    ]);

    const ticker = tickerRes.tickers.find((t) => t.coin === sym.coin);
    if (!ticker) {
      return {
        statusCode: 404,
        headers,
        body: JSON.stringify({
          ok: false,
          error: `ไม่พบคู่เหรียญ ${sym.pairLabel} บนกระดาน Bitkub (กรุณาตรวจสอบชื่อเหรียญ เช่น OP, BTC, ETH, SOL)`
        })
      };
    }

    const tf15m = analyzeTimeframe(c15, "15m");
    const tf30m = analyzeTimeframe(c30, "30m");
    const tf1H = analyzeTimeframe(c60, "1H");
    const tf1D = analyzeTimeframe(c1D, "1D");

    // 7-day return from 1D or 1H
    let ret7d = ticker.percentChange;
    if (c1D.length >= 8) {
      const old = c1D[c1D.length - 8].c;
      if (old > 0) ret7d = ((ticker.last - old) / old) * 100;
    } else if (c60.length >= 24) {
      const old = c60[Math.max(0, c60.length - 168)].c;
      if (old > 0) ret7d = ((ticker.last - old) / old) * 100;
    }

    // Weighted Multi-Timeframe Confluence Score
    // 1D (35%) + 1H (30%) + 30m (20%) + 15m (15%)
    const confluenceScore = Math.round(
      tf1D.score * 0.35 +
      tf1H.score * 0.30 +
      tf30m.score * 0.20 +
      tf15m.score * 0.15
    );

    const zoneInfo = classifyZone(ret7d, ticker.percentChange, tf1H.rsi);

    let verdict = "WAIT";
    let verdictTh = "รอดูจังหวะ (Wait & Confirm)";
    let allocationFactor = 0.5;

    if (confluenceScore >= 68 && tf1D.trend !== "BEARISH") {
      verdict = "BUY";
      verdictTh = "ได้เปรียบฝั่งซื้อ (Bullish Confluence)";
      allocationFactor = 1.0;
    } else if (confluenceScore >= 55) {
      verdict = "ACCUMULATE";
      verdictTh = "ทยอยรับตามแนวรับ (Selective Entry)";
      allocationFactor = 0.65;
    } else if (confluenceScore >= 44) {
      verdict = "WAIT";
      verdictTh = "ไซด์เวย์ / รอสัญญาณชัด (Neutral)";
      allocationFactor = 0.35;
    } else {
      verdict = "AVOID";
      verdictTh = "ชะลอการเข้าซื้อ (Bearish Pressure)";
      allocationFactor = 0.0;
    }

    // Automated risk warnings based on live market structure
    const warnings = [];
    if (ticker.thbVolume < 5000000) {
      warnings.push({
        level: "high",
        text: `สภาพคล่องต่ำ (วอลุ่ม 24 ชม. เพียง ${(ticker.thbVolume / 1e6).toFixed(2)} ล้านบาท) เสี่ยงเกิด Slippage เวลาเข้า-ออกไม้ใหญ่`
      });
    }
    if (ticker.spreadPct > 0.45) {
      warnings.push({
        level: "high",
        text: `ส่วนต่าง Bid/Ask กว้าง (${ticker.spreadPct.toFixed(2)}%) รวมค่าธรรมเนียม Bitkub ไป-กลับ ~0.535% จะมีต้นทุนแฝงสูง แนะนำตั้ง Limit Order`
      });
    }
    if (tf15m.rsi > 72 || tf1H.rsi > 72) {
      warnings.push({
        level: "medium",
        text: `สัญญาณ Overbought (RSI 15m=${tf15m.rsi}, 1H=${tf1H.rsi}) ราคาขึ้นมาเร็ว เสี่ยงโดนขายทำกำไรระยะสั้น ไม่ควรไล่ราคา`
      });
    }
    if (tf1D.trend === "BEARISH" && (tf15m.trend === "BULLISH" || tf30m.trend === "BULLISH")) {
      warnings.push({
        level: "medium",
        text: "เทรดสวนเทรนด์ใหญ่ (1D ยังเป็นขาลง แต่ 15m/30m เด้งสั้น) ควรลดขนาดไม้และตั้ง Stop Loss เข้มงวด"
      });
    }
    if (tf1H.atrPct > 3.5) {
      warnings.push({
        level: "medium",
        text: `ความผันผวนรายชั่วโมงสูงมาก (ATR 1H = ${tf1H.atrPct}%) ควรเผื่อระยะ Stop Loss ให้กว้างขึ้นและลดสัดส่วนเงินลงทุน`
      });
    }
    if (warnings.length === 0) {
      warnings.push({
        level: "low",
        text: "สภาพคล่องและส่วนต่างราคาอยู่ในเกณฑ์ดี ยังคงต้องคุม Stop Loss และหักค่าธรรมเนียม 0.25%/ขา (+VAT 7% ของค่าธรรมเนียม) เสมอ"
      });
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        ticker: {
          coin: ticker.coin,
          tvSymbol: ticker.tvSymbol,
          pairLabel: ticker.pairLabel,
          last: ticker.last,
          lowestAsk: ticker.lowestAsk,
          highestBid: ticker.highestBid,
          percentChange24h: Number(ticker.percentChange.toFixed(2)),
          ret7d: Number(ret7d.toFixed(2)),
          thbVolume: Math.round(ticker.thbVolume),
          spreadPct: Number(ticker.spreadPct.toFixed(3)),
          high24hr: ticker.high24hr,
          low24hr: ticker.low24hr
        },
        zone: zoneInfo,
        confluenceScore,
        verdict,
        verdictTh,
        allocationFactor,
        warnings,
        timeframes: {
          "15m": tf15m,
          "30m": tf30m,
          "1H": tf1H,
          "1D": tf1D
        }
      })
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        ok: false,
        error: error.message || "Failed to analyze coin"
      })
    };
  }
};
