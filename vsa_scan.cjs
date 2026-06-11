const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(process.env.TEMP + "/ohlcv_4h.json", "utf8"));
const candles = raw[0].history;

// --- Tính toán cơ bản ---
let cvd = 0;
const data = candles.map(c => {
  const spread    = c.h - c.l;
  const sellVol   = c.v - c.bv;
  const sellTx    = c.tx - c.btx;
  const delta     = c.bv - sellVol;
  cvd += delta;
  const closePos  = spread > 0 ? (c.c - c.l) / spread : 0.5; // 0=đáy, 1=đỉnh
  const upperWick = c.h - Math.max(c.o, c.c);
  const lowerWick = Math.min(c.o, c.c) - c.l;
  const body      = Math.abs(c.c - c.o);
  const avgBuy    = c.btx  > 0 ? c.bv   / c.btx  : 0;
  const avgSell   = sellTx > 0 ? sellVol / sellTx : 0;
  const buyRatio  = c.v > 0 ? c.bv / c.v : 0.5;
  return {
    time: new Date(c.t * 1000).toISOString().slice(0,16).replace("T"," "),
    ts: c.t,
    o: c.o, h: c.h, l: c.l, c: c.c,
    vol: c.v, bv: c.bv, sellVol,
    btx: c.btx, stx: sellTx,
    spread: +spread.toFixed(1),
    body:   +body.toFixed(1),
    closePos: +closePos.toFixed(3),
    upperWick: +upperWick.toFixed(1),
    lowerWick: +lowerWick.toFixed(1),
    delta:  +delta.toFixed(1),
    cvd:    +cvd.toFixed(1),
    buyRatio: +buyRatio.toFixed(3),
    avgBuy: +avgBuy.toFixed(3),
    avgSell:+avgSell.toFixed(3),
    priceChg: +(((c.c - c.o)/c.o)*100).toFixed(2)
  };
});

// --- Ngưỡng trung bình ---
const avgVol    = data.reduce((s,d) => s + d.vol,    0) / data.length;
const avgSpread = data.reduce((s,d) => s + d.spread, 0) / data.length;
const avgBody   = data.reduce((s,d) => s + d.body,   0) / data.length;
const avgDelta  = data.reduce((s,d) => s + Math.abs(d.delta), 0) / data.length;

console.log("=== THỐNG KÊ 4H / 30 NGÀY ===");
console.log("Tổng nến     : " + data.length);
console.log("Avg Volume   : " + avgVol.toFixed(0) + " BTC");
console.log("Avg Spread   : $" + avgSpread.toFixed(0));
console.log("Avg Body     : $" + avgBody.toFixed(0));
console.log("Ngưỡng scan  : Vol > " + (avgVol*2).toFixed(0) + " BTC  AND  Spread < $" + avgSpread.toFixed(0));

// --- VSA SCAN: Vol > 2x avg AND Spread < avg ---
const hits = data.filter(d => d.vol > avgVol * 2 && d.spread < avgSpread);

console.log("\nKết quả khớp : " + hits.length + " nến\n");

// --- Hàm phân loại VSA ---
function classify(d) {
  const signals = [];
  let verdict = "";

  // 1. Close position trong range
  const closeHigh = d.closePos > 0.65;  // đóng gần đỉnh
  const closeMid  = d.closePos >= 0.35 && d.closePos <= 0.65;
  const closeLow  = d.closePos < 0.35;  // đóng gần đáy

  // 2. Hướng delta
  const buyDom  = d.delta > avgDelta * 0.3;
  const sellDom = d.delta < -avgDelta * 0.3;
  const neutral = !buyDom && !sellDom;

  // 3. Nến tăng hay giảm
  const bullCandle = d.c > d.o;
  const bearCandle = d.c < d.o;

  // ---- ACCUMULATION PATTERNS ----
  // Stopping Volume: vol cao, spread nhỏ, close thấp/giữa khi giá đang giảm → supply bị hấp thụ
  if (closeLow && sellDom && d.spread < avgSpread * 0.7) {
    verdict = "ACCUMULATION — Stopping Volume";
    signals.push("Vol cao + Spread hẹp + Close đáy + Sell delta → supply đang bị hấp thụ");
  }
  // Bullish Absorption: vol cao, spread nhỏ, close giữa/thấp nhưng delta dương → buyer gom vào seller
  else if ((closeLow || closeMid) && buyDom && bearCandle) {
    verdict = "ACCUMULATION — Bullish Absorption";
    signals.push("Vol cao + Spread hẹp + Nến giảm + Delta dương → buyer ẩn đang gom");
  }
  // No Demand reversal: vol cao, close cao, delta dương
  else if (closeHigh && buyDom && bullCandle && d.spread < avgSpread * 0.8) {
    verdict = "ACCUMULATION — Buying Climax / Breakout Confirm";
    signals.push("Vol cao + Spread hẹp + Close đỉnh + Delta dương → lực mua tập trung");
  }

  // ---- DISTRIBUTION PATTERNS ----
  // Upthrust/Supply: vol cao, spread nhỏ, close thấp khi giá đang tăng → supply vào đà tăng
  else if (closeLow && buyDom && bullCandle) {
    verdict = "DISTRIBUTION — Upthrust / Supply Absorption";
    signals.push("Vol cao + Spread hẹp + Nến tăng + Close thấp + Delta dương → bán vào đà tăng");
  }
  // Bearish Distribution: vol cao, spread nhỏ, delta âm, close thấp
  else if (closeLow && sellDom) {
    verdict = "DISTRIBUTION — Bearish Effort";
    signals.push("Vol cao + Spread hẹp + Close đáy + Sell delta → phân phối rõ ràng");
  }
  // Selling Climax disguised: delta âm, close giữa, spread nhỏ
  else if (closeMid && sellDom) {
    verdict = "DISTRIBUTION — Hidden Selling";
    signals.push("Vol cao + Spread hẹp + Close giữa + Sell delta → bán ẩn, giá bị ghim");
  }

  // ---- AMBIGUOUS ----
  else if (closeMid && neutral) {
    verdict = "AMBIGUOUS — Equilibrium Test";
    signals.push("Vol cao + Spread hẹp + Delta trung tính → thị trường đang test vùng quan trọng");
  } else if (closeHigh && sellDom) {
    verdict = "AMBIGUOUS — Divergence (close cao nhưng sell dominant)";
    signals.push("Vol cao + Spread hẹp + Close đỉnh + Sell delta → tín hiệu mâu thuẫn");
  } else {
    verdict = "AMBIGUOUS — Cần thêm context";
    signals.push("Vol cao + Spread hẹp nhưng pattern chưa rõ");
  }

  return { verdict, signals };
}

// --- IN KẾT QUẢ ---
console.log("=== CHI TIẾT TỪNG NẾN ===\n");
hits.forEach((d, i) => {
  const { verdict, signals } = classify(d);
  const volMultiple = (d.vol / avgVol).toFixed(1);
  const spreadPct   = (d.spread / avgSpread * 100).toFixed(0);
  const icon = verdict.startsWith("ACC") ? "🟢" : verdict.startsWith("DIS") ? "🔴" : "⚪";

  console.log(`[${i+1}] ${d.time}  ${icon} ${verdict}`);
  console.log(`     Giá: $${d.o.toFixed(0)} → $${d.c.toFixed(0)}  (${d.priceChg >= 0 ? "+" : ""}${d.priceChg}%)`);
  console.log(`     Vol: ${d.vol.toFixed(0)} BTC (${volMultiple}x avg)  |  Spread: $${d.spread} (${spreadPct}% avg)  |  Body: $${d.body}`);
  console.log(`     Delta: ${d.delta >= 0 ? "+" : ""}${d.delta}  |  Buy%: ${(d.buyRatio*100).toFixed(1)}%  |  Close pos: ${(d.closePos*100).toFixed(0)}% range`);
  console.log(`     CVD tích lũy: ${d.cvd >= 0 ? "+" : ""}${d.cvd}`);
  console.log(`     → ${signals[0]}`);
  console.log("");
});

// --- TỔNG KẾT ---
const acc  = hits.filter(d => classify(d).verdict.startsWith("ACC")).length;
const dist = hits.filter(d => classify(d).verdict.startsWith("DIS")).length;
const amb  = hits.filter(d => classify(d).verdict.startsWith("AMB")).length;

console.log("=== TỔNG KẾT ===");
console.log("🟢 Accumulation signals : " + acc);
console.log("🔴 Distribution signals : " + dist);
console.log("⚪ Ambiguous            : " + amb);
console.log("");

// --- TIMELINE CVD tại các điểm hit ---
console.log("=== CVD TẠI CÁC ĐIỂM BẤT THƯỜNG ===");
console.log("Thời gian          | Giá      | CVD tích lũy  | Tín hiệu");
console.log("-------------------|----------|---------------|----------");
hits.forEach(d => {
  const { verdict } = classify(d);
  const icon = verdict.startsWith("ACC") ? "🟢" : verdict.startsWith("DIS") ? "🔴" : "⚪";
  const shortVerdict = verdict.split("—")[1] ? verdict.split("—")[1].trim() : verdict;
  console.log(
    d.time + " | $" +
    String(d.c.toFixed(0)).padStart(6) + " | " +
    String((d.cvd >= 0 ? "+" : "") + d.cvd).padStart(13) + " | " +
    icon + " " + shortVerdict
  );
});
