const fs = require("fs");

const ohlcvRaw   = JSON.parse(fs.readFileSync(process.env.TEMP + "/ohlcv_4h.json",   "utf8"));
const fundingRaw = JSON.parse(fs.readFileSync(process.env.TEMP + "/funding_4h.json", "utf8"));

const ohlcvCandles   = ohlcvRaw[0].history;
const fundingCandles = fundingRaw[0].history;

// --- Build OHLCV list + CVD ---
let cvd = 0;
const ohlcvList = ohlcvCandles.map(c => {
  const sellVol  = c.v - c.bv;
  const delta    = c.bv - sellVol;
  cvd += delta;
  const spread   = c.h - c.l;
  const closePos = spread > 0 ? (c.c - c.l) / spread : 0.5;
  return {
    time: new Date(c.t * 1000).toISOString().slice(0,16).replace("T"," "),
    ts: c.t,
    o: c.o, h: c.h, l: c.l, c: c.c,
    vol: +c.v.toFixed(0),
    delta: +delta.toFixed(0),
    cvd: +cvd.toFixed(0),
    spread: +spread.toFixed(0),
    closePos: +(closePos * 100).toFixed(0),
    buyRatio: +(c.bv / c.v * 100).toFixed(1),
    priceChg: +(((c.c - c.o) / c.o) * 100).toFixed(2)
  };
});
const ohlcvMap = {};
ohlcvList.forEach(c => { ohlcvMap[c.ts] = c; });

const avgVol = ohlcvList.reduce((s,d) => s + d.vol, 0) / ohlcvList.length;

// --- Build funding list ---
const fundingList = fundingCandles.map(f => ({
  time: new Date(f.t * 1000).toISOString().slice(0,16).replace("T"," "),
  ts:   f.t,
  fr:   f.c   // decimal: 0.005 = 0.5% per 8h
}));

// --- Thống kê funding ---
const sorted = [...fundingList].map(f => f.fr).sort((a,b) => a-b);
const pct = p => sorted[Math.floor(sorted.length * p / 100)];
const frAvg = sorted.reduce((s,v)=>s+v,0)/sorted.length;

// Ngưỡng dựa theo percentile thực tế
const threshHigh = pct(90);   // top 10% → extreme long pressure
const threshLow  = pct(10);   // bot 10% → extreme short pressure / negative

console.log("=== THỐNG KÊ FUNDING RATE 4H / 30 NGÀY ===");
console.log("Avg    : " + frAvg.toFixed(6) + "%  per 8h");
console.log("Min    : " + sorted[0].toFixed(6) + "%  |  Max: " + sorted[sorted.length-1].toFixed(6) + "%");
console.log("p10    : " + pct(10).toFixed(6) + "%  |  p25: " + pct(25).toFixed(6) + "%");
console.log("p50    : " + pct(50).toFixed(6) + "%  |  p75: " + pct(75).toFixed(6) + "%");
console.log("p90    : " + pct(90).toFixed(6) + "%  |  p95: " + pct(95).toFixed(6) + "%");
console.log("─────────────────────────────────────────");
console.log("Ngưỡng EXTREME HIGH (>p90): >" + threshHigh.toFixed(6) + "%");
console.log("Ngưỡng EXTREME LOW  (<p10): <" + threshLow .toFixed(6) + "%");

// --- Tìm điểm cực đoan ---
const extremes = fundingList.filter(f => f.fr >= threshHigh || f.fr <= threshLow);

// Gom cluster liên tiếp (không lặp cùng vùng)
const clusters = [];
let prev = null;
extremes.forEach(f => {
  if (!prev || f.ts - prev.ts > 8 * 3600) {
    clusters.push(f);
  } else if (Math.abs(f.fr) > Math.abs(prev.fr)) {
    clusters[clusters.length - 1] = f; // giữ điểm cực nhất
  }
  prev = f;
});

console.log("\n=== " + extremes.length + " NẾN CỰC ĐOAN → " + clusters.length + " CLUSTER ===\n");

// --- Phân tích từng cluster ---
function getCtx(ts) {
  const idx = ohlcvList.findIndex(c => c.ts === ts);
  if (idx < 0) {
    // Tìm nến gần nhất
    const closest = ohlcvList.reduce((best, c) =>
      Math.abs(c.ts - ts) < Math.abs(best.ts - ts) ? c : best, ohlcvList[0]);
    const cidx = ohlcvList.indexOf(closest);
    return { at: closest, before: ohlcvList.slice(Math.max(0,cidx-3), cidx), after: ohlcvList.slice(cidx+1, cidx+4) };
  }
  return { at: ohlcvList[idx], before: ohlcvList.slice(Math.max(0,idx-3), idx), after: ohlcvList.slice(idx+1, idx+4) };
}

const summaryRows = [];

clusters.forEach((f, i) => {
  const isHigh = f.fr >= threshHigh;
  const type   = isHigh ? "🔥 EXTREME HIGH" : "🧊 EXTREME LOW ";
  const ctx    = getCtx(f.ts);
  const c      = ctx.at;

  // CVD trend trước đó (3 nến)
  const cvdBefore = ctx.before.length >= 2
    ? ctx.before[ctx.before.length-1].cvd - ctx.before[0].cvd : 0;
  const cvdDir = cvdBefore > 1000 ? "↑ tăng" : cvdBefore < -1000 ? "↓ giảm" : "→ sideway";

  // Volume so avg
  const volMult = c ? (c.vol / avgVol).toFixed(1) : "?";

  // Tín hiệu VSA tại điểm đó
  let vsaSignal = "⚪ chưa rõ";
  if (c) {
    const bull    = c.c > c.o;
    const closeHi = c.closePos > 65;
    const closeLo = c.closePos < 35;
    const deltaPos = c.delta > 0;

    if (isHigh) {
      // Funding cao + tín hiệu price action
      if (closeLo && !deltaPos) vsaSignal = "🔴 Nến giảm + sell delta → DUMP bắt đầu";
      else if (bull && closeLo) vsaSignal = "🔴 Tăng nhưng đóng đáy → UPTHRUST / distribution";
      else if (!deltaPos && bull) vsaSignal = "⚠️  Bearish divergence — giá tăng nhưng delta âm";
      else if (closeLo && deltaPos) vsaSignal = "⚠️  Funding cao + close đáy + buy delta — hấp thụ";
      else if (closeHi && !deltaPos) vsaSignal = "⚠️  Close đỉnh nhưng sell delta — bearish ẩn";
      else vsaSignal = "⚪ Funding cao, giá chưa phản ứng rõ";
    } else {
      // Funding thấp/âm + tín hiệu price action
      if (closeHi && deltaPos) vsaSignal = "🟢 Tăng + close đỉnh + buy delta → SHORT SQUEEZE";
      else if (!bull && deltaPos) vsaSignal = "🟢 BULLISH DIV — giảm nhưng buy delta";
      else if (closeHi && !deltaPos) vsaSignal = "⚠️  Tăng nhưng sell delta — cẩn thận false squeeze";
      else if (closeLo) vsaSignal = "⚠️  Funding âm + close đáy — short chưa bị squeeze";
      else vsaSignal = "⚪ Funding thấp, tín hiệu chưa rõ";
    }
  }

  // Kết quả thực tế sau 3 nến (12h)
  const laterIdx = ctx.after.length > 0 ? ctx.after.length - 1 : -1;
  let actual = "N/A"; let actualChg = 0;
  if (laterIdx >= 0 && c) {
    actualChg = ((ctx.after[laterIdx].c - c.c) / c.c * 100);
    const dir = actualChg > 0.5 ? "↑" : actualChg < -0.5 ? "↓" : "→";
    actual = dir + " " + (actualChg >= 0?"+":"") + actualChg.toFixed(2) + "%";
  }

  // Dự đoán đúng không?
  const expected = isHigh ? "giảm" : "tăng";
  let correct = "⚪";
  if (laterIdx >= 0) {
    if (isHigh  && actualChg < -0.5) correct = "✅";
    else if (isHigh  && actualChg > 0.5)  correct = "❌";
    else if (!isHigh && actualChg > 0.5)  correct = "✅";
    else if (!isHigh && actualChg < -0.5) correct = "❌";
    else correct = "⚪ flat";
  }

  console.log(`[${i+1}] ${f.time}   ${type}`);
  console.log(`     Funding Rate : ${f.fr.toFixed(6)}%  (p${isHigh?90:10} ngưỡng: ${(isHigh?threshHigh:threshLow).toFixed(6)}%)`);
  if (c) {
    console.log(`     Giá          : $${c.o.toFixed(0)} → $${c.c.toFixed(0)}  (${c.priceChg>=0?"+":""}${c.priceChg}%)`);
    console.log(`     Volume       : ${c.vol.toLocaleString()} BTC  (${volMult}x avg)  |  Buy%: ${c.buyRatio}%`);
    console.log(`     Delta        : ${c.delta>=0?"+":""}${c.delta}  |  Close pos: ${c.closePos}% range`);
    console.log(`     CVD          : ${c.cvd>=0?"+":""}${c.cvd}  (CVD trước đó: ${cvdDir})`);
  }
  console.log(`     VSA Signal   : ${vsaSignal}`);
  console.log(`     Thực tế 12h  : ${actual}   Dự đoán ${expected} → ${correct}`);
  console.log("");

  summaryRows.push({ time: f.time, fr: f.fr, type: isHigh?"HIGH":"LOW", vsaSignal, actual, correct });
});

// --- Bảng tổng hợp ---
console.log("=== BẢNG TỔNG HỢP ===");
console.log("Thời gian          | FR%      | Loại  | Thực tế 12h | Kết quả");
console.log("-------------------|----------|-------|-------------|--------");
summaryRows.forEach(r => {
  console.log(
    r.time + " | " +
    (r.fr.toFixed(6)+"%").padStart(10) + " | " +
    r.type.padStart(5) + " | " +
    r.actual.padStart(11) + " | " + r.correct
  );
});

// --- Tỷ lệ chính xác ---
const results = summaryRows.map(r => r.correct);
const ok   = results.filter(r => r === "✅").length;
const fail = results.filter(r => r === "❌").length;
const flat = results.filter(r => r.includes("flat")).length + results.filter(r => r === "⚪").length;
const total = summaryRows.length;

console.log("\n=== TỶ LỆ FUNDING CỰC ĐOAN → DỰ BÁO ĐẢO CHIỀU ===");
console.log("Đúng hướng  : " + ok   + "/" + total + " (" + (total?ok/total*100:0).toFixed(0) + "%)");
console.log("Sai hướng   : " + fail + "/" + total + " (" + (total?fail/total*100:0).toFixed(0) + "%)");
console.log("Sideway/N/A : " + flat + "/" + total + " (" + (total?flat/total*100:0).toFixed(0) + "%)");
