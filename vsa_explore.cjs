const fs = require("fs");
const raw = JSON.parse(fs.readFileSync(process.env.TEMP + "/ohlcv_4h.json", "utf8"));
const candles = raw[0].history;

let cvd = 0;
const data = candles.map(c => {
  const spread  = c.h - c.l;
  const sellVol = c.v - c.bv;
  const delta   = c.bv - sellVol;
  cvd += delta;
  const closePos = spread > 0 ? (c.c - c.l) / spread : 0.5;
  return {
    time: new Date(c.t * 1000).toISOString().slice(0,16).replace("T"," "),
    o: c.o, h: c.h, l: c.l, c: c.c,
    vol: c.v, spread: +spread.toFixed(0),
    delta: +delta.toFixed(0),
    cvd: +cvd.toFixed(0),
    buyRatio: +(c.bv/c.v*100).toFixed(1),
    closePos: +(closePos*100).toFixed(0),
    priceChg: +(((c.c-c.o)/c.o)*100).toFixed(2)
  };
});

const avgVol    = data.reduce((s,d) => s+d.vol,    0)/data.length;
const avgSpread = data.reduce((s,d) => s+d.spread, 0)/data.length;
const maxVol    = Math.max(...data.map(d=>d.vol));
const minSpread = Math.min(...data.map(d=>d.spread));

// Phân bố volume
console.log("=== PHÂN BỐ VOLUME (4h/30 ngày) ===");
console.log("Avg: " + avgVol.toFixed(0) + " | Max: " + maxVol.toFixed(0) + " | 2x avg = " + (avgVol*2).toFixed(0));
const v1 = data.filter(d=>d.vol < avgVol*0.5).length;
const v2 = data.filter(d=>d.vol >= avgVol*0.5 && d.vol < avgVol).length;
const v3 = data.filter(d=>d.vol >= avgVol && d.vol < avgVol*1.5).length;
const v4 = data.filter(d=>d.vol >= avgVol*1.5 && d.vol < avgVol*2).length;
const v5 = data.filter(d=>d.vol >= avgVol*2).length;
console.log("< 0.5x avg  : " + v1);
console.log("0.5-1x avg  : " + v2);
console.log("1-1.5x avg  : " + v3);
console.log("1.5-2x avg  : " + v4);
console.log(">= 2x avg   : " + v5 + "  ← ngưỡng cũ");

// Phân bố spread
console.log("\n=== PHÂN BỐ SPREAD (4h/30 ngày) ===");
console.log("Avg: $" + avgSpread.toFixed(0) + " | Min: $" + minSpread);
const s1 = data.filter(d=>d.spread < avgSpread*0.5).length;
const s2 = data.filter(d=>d.spread >= avgSpread*0.5 && d.spread < avgSpread).length;
const s3 = data.filter(d=>d.spread >= avgSpread && d.spread < avgSpread*1.5).length;
const s4 = data.filter(d=>d.spread >= avgSpread*1.5 && d.spread < avgSpread*2).length;
const s5 = data.filter(d=>d.spread >= avgSpread*2).length;
console.log("< 0.5x avg  : " + s1);
console.log("0.5-1x avg  : " + s2);
console.log("1-1.5x avg  : " + s3);
console.log("1.5-2x avg  : " + s4);
console.log(">= 2x avg   : " + s5);

// Mối quan hệ Vol-Spread: nến vol cao thường có spread như thế nào?
console.log("\n=== SPREAD CỦA CÁC NẾN VOL CAO ===");
const highVol = data.filter(d=>d.vol > avgVol*1.5).sort((a,b)=>b.vol-a.vol);
console.log("Có " + highVol.length + " nến vol > 1.5x avg:");
console.log("Thời gian          | Vol (xAvg) | Spread ($) | Spread/Avg | Delta      | Close% | Δ%");
console.log("-------------------|------------|------------|------------|------------|--------|-----");
highVol.forEach(d => {
  const vx = (d.vol/avgVol).toFixed(1);
  const sx = (d.spread/avgSpread*100).toFixed(0);
  console.log(
    d.time + " | " +
    (d.vol.toFixed(0)+" ("+vx+"x)").padStart(12) + " | " +
    ("$"+d.spread).padStart(10) + " | " +
    (sx+"%").padStart(10) + " | " +
    ((d.delta>=0?"+":"")+d.delta).padStart(10) + " | " +
    (d.closePos+"%").padStart(6) + " | " +
    ((d.priceChg>=0?"+":"")+d.priceChg+"%")
  );
});

// Tìm ngưỡng thực tế: vol cao + spread TƯƠNG ĐỐI thấp so với các nến vol cao khác
console.log("\n=== VSA THỰC TẾ: Vol > 1.5x avg, Spread < median spread của nhóm vol cao ===");
const medSpreadHighVol = highVol.slice().sort((a,b)=>a.spread-b.spread)[Math.floor(highVol.length/2)]?.spread || avgSpread;
console.log("Median spread của nhóm vol cao: $" + medSpreadHighVol);
const vsaHits = highVol.filter(d => d.spread < medSpreadHighVol);
console.log("Nến khớp (vol cao + spread dưới median nhóm): " + vsaHits.length);

vsaHits.forEach(d => {
  const bullCandle = d.c > d.o;
  const closeLow   = d.closePos < 35;
  const closeMid   = d.closePos >= 35 && d.closePos <= 65;
  const closeHigh  = d.closePos > 65;
  const sellDelta  = d.delta < 0;
  const buyDelta   = d.delta > 0;

  let pattern = "";
  if (bullCandle && closeLow)                    pattern = "🔴 UPTHRUST / Distribution — tăng nhưng đóng đáy";
  else if (!bullCandle && buyDelta)              pattern = "🟢 STOPPING VOLUME / Accumulation — giảm nhưng buy delta";
  else if (!bullCandle && closeLow && sellDelta) pattern = "🔴 DISTRIBUTION — sell dominant, close đáy";
  else if (closeMid && sellDelta)                pattern = "🔴 HIDDEN SELLING — spread hẹp, bán ẩn giữa range";
  else if (closeHigh && buyDelta)                pattern = "🟢 ACCUMULATION / Strength — vol cao, close đỉnh";
  else if (closeMid && buyDelta)                 pattern = "🟢 ABSORPTION — buy delta, close giữa";
  else                                           pattern = "⚪ AMBIGUOUS";

  console.log("\n  " + d.time + "  " + pattern);
  console.log("  Giá: $"+d.o+" → $"+d.c+" ("+( d.priceChg>=0?"+":"")+d.priceChg+"%) | Spread: $"+d.spread+" | Vol: "+d.vol.toFixed(0)+" ("+( d.vol/avgVol).toFixed(1)+"x)");
  console.log("  Delta: "+(d.delta>=0?"+":"")+d.delta+" | Buy%: "+d.buyRatio+"% | Close: "+d.closePos+"% range | CVD: "+(d.cvd>=0?"+":"")+d.cvd);
});
