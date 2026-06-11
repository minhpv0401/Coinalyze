const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(process.env.TEMP + "/ohlcv_clean.json", "utf8"));
const candles = raw[0].history;

const data = candles.map(c => {
  const sellVol = c.v - c.bv;
  const sellTx  = c.tx - c.btx;
  const avgBuy  = c.btx  > 0 ? c.bv  / c.btx  : 0;
  const avgSell = sellTx > 0 ? sellVol / sellTx : 0;
  const ratio   = avgSell > 0 ? avgBuy / avgSell : 0;
  const spread  = c.h - c.l;
  const closePos = spread > 0 ? ((c.c - c.l) / spread * 100) : 50; // % vị trí close trong range
  const delta   = c.bv - sellVol;
  const buyRatio = c.v > 0 ? (c.bv / c.v * 100) : 50;

  return {
    time:      new Date(c.t * 1000).toISOString().slice(0,16).replace("T"," "),
    open:      c.o, high: c.h, low: c.l, close: c.c,
    totalVol:  +c.v.toFixed(2),
    buyVol:    +c.bv.toFixed(2),
    sellVol:   +sellVol.toFixed(2),
    btx:       c.btx,
    stx:       sellTx,
    avgBuy:    +avgBuy.toFixed(4),
    avgSell:   +avgSell.toFixed(4),
    ratio:     +ratio.toFixed(2),
    delta:     +delta.toFixed(2),
    buyRatio:  +buyRatio.toFixed(1),
    closePos:  +closePos.toFixed(1),
    priceChg:  +(((c.c - c.o) / c.o) * 100).toFixed(3),
    spread:    +spread.toFixed(1)
  };
});

// Tính trung bình toàn bộ để so sánh
const avgVol     = data.reduce((s,d) => s + d.totalVol, 0) / data.length;
const avgRatio   = data.reduce((s,d) => s + d.ratio, 0) / data.length;

// --- TÌM NẾN avg_buy_size > 3x avg_sell_size ---
const hits = data.filter(d => d.ratio >= 3.0);

console.log("=== SCAN: avg_buy_size > 3x avg_sell_size ===");
console.log("Tổng nến quét: " + data.length + " | Trung bình ratio: " + avgRatio.toFixed(2) + "x | Trung bình volume: " + avgVol.toFixed(1));
console.log("Số nến khớp  : " + hits.length + "\n");

if (hits.length === 0) {
  console.log("Không tìm thấy nến nào có ratio >= 3x trong 7 ngày qua.");
} else {
  console.log("Thời gian          | Giá đóng | Δ%     | Vol    | Buy%  | Ratio   | AvgBuy  | AvgSell | Delta      | Close% | Đọc nến");
  console.log("-------------------|----------|--------|--------|-------|---------|---------|---------|------------|--------|--------");

  hits.forEach(d => {
    // Đọc ý nghĩa nến theo VSA
    let vsaSignal = "";
    const volAboveAvg = d.totalVol > avgVol * 1.5;
    const volBelow    = d.totalVol < avgVol * 0.7;

    if (d.delta > 0 && d.closePos > 60) vsaSignal = "Mua mạnh - lực tăng";
    else if (d.delta > 0 && d.closePos < 40) vsaSignal = "Mua lớn nhưng close thấp - hấp thụ?";
    else if (d.delta > 0 && d.closePos >= 40 && d.closePos <= 60) vsaSignal = "Mua ròng - close giữa";
    if (volBelow && d.ratio >= 3) vsaSignal += " [vol thấp]";
    if (volAboveAvg && d.ratio >= 3) vsaSignal += " [vol cao]";

    console.log(
      d.time + " | " +
      String(d.close.toFixed(0)).padStart(8) + " | " +
      (d.priceChg >= 0 ? "+" : "") + String(d.priceChg.toFixed(2) + "%").padStart(6) + " | " +
      String(d.totalVol.toFixed(0)).padStart(6) + " | " +
      String(d.buyRatio + "%").padStart(5) + " | " +
      String(d.ratio + "x").padStart(7) + " | " +
      String(d.avgBuy.toFixed(3)).padStart(7) + " | " +
      String(d.avgSell.toFixed(3)).padStart(7) + " | " +
      String((d.delta >= 0 ? "+" : "") + d.delta.toFixed(1)).padStart(10) + " | " +
      String(d.closePos + "%").padStart(6) + " | " +
      vsaSignal
    );
  });
}

// --- PHÂN TÍCH THEO NHÓM THỜI GIAN ---
console.log("\n=== PHÂN BỐ THEO NGÀY ===");
const byDay = {};
hits.forEach(d => {
  const day = d.time.slice(0,10);
  if (!byDay[day]) byDay[day] = [];
  byDay[day].push(d);
});
Object.keys(byDay).sort().forEach(day => {
  const arr = byDay[day];
  const maxRatio = Math.max(...arr.map(d => d.ratio));
  const totalDelta = arr.reduce((s,d) => s + d.delta, 0);
  console.log("  " + day + ": " + arr.length + " nến | Ratio cao nhất: " + maxRatio + "x | Delta cộng dồn: " + (totalDelta >= 0 ? "+" : "") + totalDelta.toFixed(1));
});

// --- TOP 5 RATIO CAO NHẤT ---
console.log("\n=== TOP 5 NẾN RATIO CAO NHẤT (mọi nến) ===");
const top5 = [...data].sort((a,b) => b.ratio - a.ratio).slice(0,5);
console.log("Thời gian          | Ratio   | Close    | Delta      | Buy% | Close%");
console.log("-------------------|---------|----------|------------|------|-------");
top5.forEach(d => {
  console.log(
    d.time + " | " +
    String(d.ratio + "x").padStart(7) + " | " +
    String("$" + d.close.toFixed(0)).padStart(8) + " | " +
    String((d.delta >= 0 ? "+" : "") + d.delta.toFixed(1)).padStart(10) + " | " +
    String(d.buyRatio + "%").padStart(4) + " | " +
    d.closePos + "%"
  );
});

// --- CONTEXT: ratio phân phối toàn bộ ---
console.log("\n=== PHÂN PHỐI RATIO TOÀN BỘ 161 NẾN ===");
const r1 = data.filter(d => d.ratio < 0.8).length;
const r2 = data.filter(d => d.ratio >= 0.8 && d.ratio < 1.25).length;
const r3 = data.filter(d => d.ratio >= 1.25 && d.ratio < 2).length;
const r4 = data.filter(d => d.ratio >= 2 && d.ratio < 3).length;
const r5 = data.filter(d => d.ratio >= 3).length;
console.log("  < 0.8x  (sell dominant) : " + r1 + " nến (" + (r1/data.length*100).toFixed(1) + "%)");
console.log("  0.8-1.25x (cân bằng)   : " + r2 + " nến (" + (r2/data.length*100).toFixed(1) + "%)");
console.log("  1.25-2x  (buy nhẹ)     : " + r3 + " nến (" + (r3/data.length*100).toFixed(1) + "%)");
console.log("  2-3x     (buy mạnh)    : " + r4 + " nến (" + (r4/data.length*100).toFixed(1) + "%)");
console.log("  >= 3x    (tổ chức?)    : " + r5 + " nến (" + (r5/data.length*100).toFixed(1) + "%)");
