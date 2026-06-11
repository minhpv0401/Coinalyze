const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(process.env.TEMP + "/ohlcv_clean.json", "utf8"));
const candles = raw[0].history;

let cvd = 0;
const data = candles.map(c => {
  const delta = c.bv - (c.v - c.bv);
  cvd += delta;
  return {
    time: new Date(c.t * 1000).toISOString().slice(0,16).replace("T"," "),
    open: c.o, high: c.h, low: c.l, close: c.c,
    volume: +c.v.toFixed(2),
    buy_ratio: +(c.bv / c.v * 100).toFixed(1),
    delta: +delta.toFixed(2),
    cvd: +cvd.toFixed(2)
  };
});

// Summary theo ngày
const days = {};
data.forEach(d => {
  const day = d.time.slice(0,10);
  if (!days[day]) days[day] = [];
  days[day].push(d);
});

console.log("\n=== CVD THEO TỪNG NGÀY ===");
console.log("Ngày       | Giá mở → đóng       | Δ giá   | CVD đầu → cuối         | Δ CVD     | Tín hiệu");
console.log("-----------|---------------------|---------|------------------------|-----------|----------");

const dayKeys = Object.keys(days).sort();
dayKeys.forEach(day => {
  const arr = days[day];
  const first = arr[0], last = arr[arr.length-1];
  const pChg = ((last.close - first.open) / first.open * 100).toFixed(2);
  const cChg = (last.cvd - first.cvd).toFixed(0);
  const priceUp = parseFloat(pChg) > 0;
  const cvdUp = parseFloat(cChg) > 0;
  let signal = "Xac nhan";
  if (priceUp && !cvdUp) signal = "BEARISH DIV";
  if (!priceUp && cvdUp) signal = "BULLISH DIV";
  const pStr = (pChg > 0 ? "+" : "") + pChg + "%";
  const cStr = (cChg > 0 ? "+" : "") + cChg;
  console.log(`${day} | ${String(first.open.toFixed(0)).padStart(7)} -> ${String(last.close.toFixed(0)).padStart(7)} | ${pStr.padStart(7)} | ${String(first.cvd.toFixed(0)).padStart(10)} -> ${String(last.cvd.toFixed(0)).padStart(10)} | ${cStr.padStart(9)} | ${signal}`);
});

// Tổng quan
const firstC = data[0], lastC = data[data.length-1];
const totalP = ((lastC.close - firstC.open)/firstC.open*100).toFixed(2);
const totalCvd = (lastC.cvd - firstC.cvd).toFixed(0);
console.log("\n=== TONG KET 7 NGAY ===");
console.log("Gia   : " + firstC.open + " -> " + lastC.close + "  (" + (totalP > 0 ? "+" : "") + totalP + "%)");
console.log("CVD   : " + firstC.cvd.toFixed(0) + " -> " + lastC.cvd.toFixed(0) + "  (" + (totalCvd > 0 ? "+" : "") + totalCvd + ")");
const pUp = parseFloat(totalP) > 0, cUp = parseFloat(totalCvd) > 0;
if (pUp && cUp)   console.log("Ket luan: Gia tang + CVD tang -> XU HUONG TANG DUOC XAC NHAN");
if (pUp && !cUp)  console.log("Ket luan: Gia tang nhung CVD giam -> BEARISH DIVERGENCE, can than dao chieu");
if (!pUp && cUp)  console.log("Ket luan: Gia giam nhung CVD tang -> BULLISH DIVERGENCE, co the day");
if (!pUp && !cUp) console.log("Ket luan: Gia giam + CVD giam -> XU HUONG GIAM DUOC XAC NHAN");

// Top divergence 6h windows
console.log("\n=== DIVERGENCE MANH NHAT (cua so 6 nen) ===");
const divs = [];
for (let i = 6; i < data.length; i++) {
  const prev = data[i-6], curr = data[i];
  const pChg = (curr.close - prev.close) / prev.close * 100;
  const cChg = curr.cvd - prev.cvd;
  if (Math.abs(pChg) > 0.8) {
    const pUp2 = pChg > 0, cUp2 = cChg > 0;
    if (pUp2 !== cUp2) divs.push({ time: curr.time, pChg: pChg.toFixed(2), cChg: cChg.toFixed(0), type: pUp2 ? "BEARISH DIV" : "BULLISH DIV", close: curr.close });
  }
}
if (divs.length === 0) console.log("  Khong co divergence manh trong 6h.");
divs.forEach(d => console.log("  " + d.time + " | Gia " + (d.pChg>0?"+":"") + d.pChg + "% | CVD " + (d.cChg>0?"+":"") + d.cChg + " | $" + d.close + " | " + d.type));

// Buy ratio
const avgBR = (data.reduce((s,d)=>s+d.buy_ratio,0)/data.length).toFixed(1);
const maxBR = Math.max(...data.map(d=>d.buy_ratio));
const minBR = Math.min(...data.map(d=>d.buy_ratio));
console.log("\n=== BUY RATIO ===");
console.log("Trung binh: " + avgBR + "%  |  Max: " + maxBR + "%  |  Min: " + minBR + "%  (neutral = 50%)");
if (avgBR > 51) console.log("-> Thien ve MUA trong 7 ngay qua");
else if (avgBR < 49) console.log("-> Thien ve BAN trong 7 ngay qua");
else console.log("-> Can bang, khong ro huong");
