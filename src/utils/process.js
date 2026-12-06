function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function toCanvas(arr, w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const d = ctx.createImageData(w, h);
  for (let i = 0; i < arr.length; i++) {
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = arr[i];
    d.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

function toURL(arr, w, h, k = 1) {
  const c = toCanvas(arr, w, h);
  if (k === 1) return c.toDataURL();
  const big = document.createElement("canvas");
  big.width = w * k; big.height = h * k;
  big.getContext("2d").drawImage(c, 0, 0, big.width, big.height);
  return big.toDataURL();
}

// Scale so letters are about targetH pixels tall, with a white border (OCR likes both)
function scaledURL(arr, w, h, targetH, hs) {
  const k = targetH / hs, sw = Math.round(w * k), sh = Math.round(h * k), pad = 40;
  const out = document.createElement("canvas");
  out.width = sw + 2 * pad; out.height = sh + 2 * pad;
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(toCanvas(arr, w, h), pad, pad, sw, sh);
  return out.toDataURL();
}

function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, max = 0, t = 0;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sB += i * hist[i];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > max) { max = v; t = i; }
  }
  return t;
}

// Black text on white, text is the dark minority
function binarize(arr, offset) {
  const h = new Array(256).fill(0);
  arr.forEach((g) => h[g]++);
  const t = Math.max(0, Math.min(255, otsu(h, arr.length) + offset));
  const bin = arr.map((g) => (g > t ? 255 : 0));
  let dark = 0;
  bin.forEach((v) => { if (!v) dark++; });
  if (dark > arr.length / 2) for (let i = 0; i < bin.length; i++) bin[i] = 255 - bin[i];
  return { bin, t };
}

// Find plate candidates: take vertical edges, smear them sideways so the letters
// join into one blob, then keep blobs with a plate-like shape and letter-like columns.
function locate(enh, w, h) {
  const s = Math.min(1, 400 / w), sw = Math.round(w * s), sh = Math.round(h * s), N = sw * sh;
  const g = new Uint8Array(N);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) g[y * sw + x] = enh[Math.floor(y / s) * w + Math.floor(x / s)];
  const e = new Uint8Array(N);
  for (let y = 0; y < sh; y++)
    for (let x = 1; x < sw - 1; x++) if (Math.abs(g[y * sw + x + 1] - g[y * sw + x - 1]) > 60) e[y * sw + x] = 1;

  const r = Math.max(1, Math.round(sw * 0.015)), wide = new Uint8Array(N), m = new Uint8Array(N);
  for (let y = 0; y < sh; y++) {
    const P = new Int32Array(sw + 1);
    for (let x = 0; x < sw; x++) P[x + 1] = P[x] + e[y * sw + x];
    for (let x = 0; x < sw; x++) wide[y * sw + x] = P[Math.min(sw, x + r + 1)] - P[Math.max(0, x - r)] > 0 ? 1 : 0;
  }
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      m[i] = wide[i] || (y > 0 && wide[i - sw]) || (y < sh - 1 && wide[i + sw]) ? 1 : 0;
    }

  const seen = new Uint8Array(N), stack = new Int32Array(N), found = [];
  for (let i0 = 0; i0 < N; i0++) {
    if (!m[i0] || seen[i0]) continue;
    let sp = 0, x0 = sw, x1 = 0, y0 = sh, y1 = 0;
    stack[sp++] = i0; seen[i0] = 1;
    while (sp) {
      const i = stack[--sp], x = i % sw, y = (i - x) / sw;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && m[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < sw - 1 && m[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && m[i - sw] && !seen[i - sw]) { seen[i - sw] = 1; stack[sp++] = i - sw; }
      if (y < sh - 1 && m[i + sw] && !seen[i + sw]) { seen[i + sw] = 1; stack[sp++] = i + sw; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, ar = bw / bh;
    if (bh < 6 || bw < 0.08 * sw || bw > 0.95 * sw || ar < 1.3 || ar > 7) continue;
    const cols = new Array(bw).fill(0);
    let ec = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (e[y * sw + x]) { ec++; cols[x - x0]++; }
    let runs = 0, prev = false;
    for (const c of cols) { const on = c > 0.12 * bh; if (on && !prev) runs++; prev = on; }
    if (runs < 5) continue;
    found.push({ score: (ec / (bw * bh)) * Math.min(runs, 10), x0, y0, bw, bh });
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, 3).map((c) => {
    const padX = c.bw * 0.05, padY = c.bh * 0.15;
    const x = Math.max(0, Math.round((c.x0 - padX) / s)), y = Math.max(0, Math.round((c.y0 - padY) / s));
    return { x, y, w: Math.min(w - x, Math.round((c.bw + 2 * padX) / s)), h: Math.min(h - y, Math.round((c.bh + 2 * padY) / s)) };
  });
}

// Smooth upscale of a gray array to width W. Upscaling BEFORE thresholding keeps letter edges clean.
function upscale(arr, w, h, W) {
  const k = Math.max(1, W / w), nw = Math.round(w * k), nh = Math.round(h * k);
  const o = document.createElement("canvas");
  o.width = nw; o.height = nh;
  const ctx = o.getContext("2d");
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(toCanvas(arr, w, h), 0, 0, nw, nh);
  const d = ctx.getImageData(0, 0, nw, nh).data, out = new Uint8ClampedArray(nw * nh);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  return { arr: out, w: nw, h: nh };
}

// Label connected blobs of "ink" (1 = ink), 8-connected
function labelComps(ink, w, h) {
  const N = w * h, lab = new Int32Array(N), stack = new Int32Array(N), comps = [];
  for (let i0 = 0; i0 < N; i0++) {
    if (!ink[i0] || lab[i0]) continue;
    const id = comps.length + 1;
    let sp = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[sp++] = i0; lab[i0] = id;
    while (sp) {
      const i = stack[--sp], x = i % w, y = (i - x) / w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (ink[j] && !lab[j]) { lab[j] = id; stack[sp++] = j; }
        }
    }
    comps.push({ id, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return { lab, comps };
}

// Remove the plate frame (long bars, anything touching the edge), then close small gaps inside letters
function closeInk(ink, w, h) {
  const { lab, comps } = labelComps(ink, w, h), out = Uint8Array.from(ink);
  for (const c of comps)
    if (c.x0 === 0 || c.y0 === 0 || c.x1 === w - 1 || c.y1 === h - 1 || c.w > 0.6 * w || c.h > 0.9 * h || c.w > 3 * c.h)
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) if (lab[y * w + x] === c.id) out[y * w + x] = 0;
  const r = Math.max(2, Math.round(w * 0.006));
  const pass = (src, horizontal, grow) => {
    const dst = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = grow ? 0 : 1;
        for (let d = -r; d <= r; d++) {
          const xx = horizontal ? x + d : x, yy = horizontal ? y : y + d;
          const sv = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
          if (grow ? sv : !sv) { v = grow ? 1 : 0; break; }
        }
        dst[y * w + x] = v;
      }
    return dst;
  };
  return pass(pass(pass(pass(out, true, true), false, true), true, false), false, false);
}

// Holes inside one letter (8 and 0 have one or two, 5 and 7 have none) and where the biggest hole sits
function holesOf(c, lab) {
  const W = c.w, H = c.h, seen = new Uint8Array(W * H);
  const inside = (x, y) => lab.data[(c.y0 + y) * lab.w + c.x0 + x] !== c.id;
  const stack = [];
  const push = (x, y) => { if (x >= 0 && y >= 0 && x < W && y < H && !seen[y * W + x] && inside(x, y)) { seen[y * W + x] = 1; stack.push(x, y); } };
  for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
  for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1);
  }
  let count = 0, bestArea = 0, bestY = 0.5;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (seen[y * W + x] || !inside(x, y)) continue;
      let area = 0, sy = 0;
      const st = [x, y]; seen[y * W + x] = 1;
      while (st.length) {
        const cy = st.pop(), cx = st.pop(); area++; sy += cy;
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]])
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[ny * W + nx] && inside(nx, ny)) { seen[ny * W + nx] = 1; st.push(nx, ny); }
      }
      if (area > 0.01 * W * H) { count++; if (area > bestArea) { bestArea = area; bestY = sy / area / H; } }
    }
  return { holes: count, hy: bestY };
}

// Pick out the plate's letters and digits (black on white). Frame, screws, "IND" and glare are dropped.
function charsFrom(ink, w, h) {
  const { lab, comps } = labelComps(ink, w, h);
  const cs = comps.filter((c) =>
    c.h >= 0.2 * h && c.h <= 0.95 * h && c.w <= 1.3 * c.h && c.w >= 0.04 * c.h &&
    c.x0 > 0 && c.y0 > 0 && c.x1 < w - 1 && c.y1 < h - 1);
  if (cs.length < 4) return null;
  let best = cs[0], bestN = 0;
  for (const c of cs) {
    const n = cs.filter((d) => Math.abs(d.h - c.h) <= 0.15 * c.h).length;
    if (n > bestN) { bestN = n; best = c; }
  }
  const hs = best.h, cy = best.y0 + hs / 2;
  const same = cs.filter((c) => Math.abs(c.h - hs) <= 0.2 * hs);
  // Two-row plates: two bands of letters, one above the other
  const mid = (c) => c.y0 + c.h / 2, byX = (a, b) => a.x0 - b.x0;
  const byY = [...same].sort((a, b) => mid(a) - mid(b)), bands = [[byY[0]]];
  for (const c of byY.slice(1)) {
    const last = bands[bands.length - 1];
    if (mid(c) - mid(last[last.length - 1]) > 0.6 * hs) bands.push([c]); else last.push(c);
  }
  const big = bands.filter((b) => b.length >= 3), nRows = big.length === 2 ? 2 : 1;
  let order, rowLists = null;
  if (nRows === 2) {
    const A = [...big[0]].sort(byX), B = [...big[1]].sort(byX);
    // anything sticking out to the left of the other row (a hologram sticker) is not a character
    rowLists = [A.filter((c) => c.x1 >= B[0].x0 + 0.2 * hs), B.filter((c) => c.x1 >= A[0].x0 + 0.2 * hs)];
    order = [...rowLists[0], ...rowLists[1]];
  } else order = same.filter((c) => Math.abs(mid(c) - cy) <= 0.3 * hs).sort(byX);
  if (order.length < 4) return null;

  const render = (list) => {
    const ids = new Set(list.map((c) => c.id));
    const gx0 = Math.min(...list.map((c) => c.x0)), gx1 = Math.max(...list.map((c) => c.x1));
    const gy0 = Math.min(...list.map((c) => c.y0)), gy1 = Math.max(...list.map((c) => c.y1));
    const gw = gx1 - gx0 + 1, gh = gy1 - gy0 + 1, arr = new Uint8ClampedArray(gw * gh).fill(255);
    for (let y = gy0; y <= gy1; y++)
      for (let x = gx0; x <= gx1; x++) if (ids.has(lab[y * w + x])) arr[(y - gy0) * gw + x - gx0] = 0;
    return { arr, w: gw, h: gh, gx0, gw };
  };
  const all = render(order);

  // V and Y look alike to OCR. Two arms on top, one stem at the bottom; a V narrows steadily,
  // a Y narrows by halfway and then stays a thin stem.
  const vy = [];
  if (nRows === 1)
    for (const c of order) {
      const rws = [];
      for (let y = c.y0; y <= c.y1; y++) {
        let mn = w, mx = -1, runs = 0, prev = false;
        for (let x = c.x0; x <= c.x1; x++) {
          const on = lab[y * w + x] === c.id;
          if (on) { if (x < mn) mn = x; mx = x; if (!prev) runs++; }
          prev = on;
        }
        rws.push({ span: mx >= mn ? mx - mn + 1 : 0, runs });
      }
      const H = rws.length, at = (f) => rws[Math.min(H - 1, Math.floor(f * H))];
      const avg = (a, b) => {
        let sum = 0, n = 0;
        for (let i = Math.floor(a * H); i < Math.max(Math.floor(a * H) + 1, Math.floor(b * H)); i++) { sum += rws[Math.min(H - 1, i)].span; n++; }
        return sum / n;
      };
      const bottom = avg(0.85, 0.97), midW = avg(0.55, 0.68), top = avg(0, 0.1);
      if (bottom > 0 && at(0.06).runs === 2 && at(0.25).runs === 2 && at(0.9).runs === 1 && top / bottom >= 2.3)
        vy.push({ pos: ((c.x0 + c.x1) / 2 - all.gx0) / all.gw, cls: midW / bottom >= 1.4 ? "V" : "Y" });
    }

  // each letter on its own, for reading one character at a time
  const glyphImgs = order.map((c) => {
    const arr = new Uint8ClampedArray(c.w * c.h).fill(255);
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (lab[(c.y0 + y) * w + c.x0 + x] === c.id) arr[y * c.w + x] = 0;
    return { arr, w: c.w, h: c.h };
  });
  const labInfo = { data: lab, w };
  const glyphs = order.map((c) => holesOf(c, labInfo));
  return {
    arr: all.arr, w: all.w, h: all.h, hs, n: order.length, vy, rows: nRows, glyphs, glyphImgs,
    rowArrs: rowLists ? rowLists.map(render) : null,
  };
}

function cleanChars(bin, w, h) {
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = bin[i] ? 0 : 1;
  const r1 = charsFrom(ink, w, h);
  if (r1 && r1.n >= 10) return r1;
  // Too few letters found: some may be broken or hidden by the frame. Try again with gaps closed.
  const r2 = charsFrom(closeInk(ink, w, h), w, h);
  return r2 && r2.n <= 11 && (!r1 || r2.n > r1.n) ? r2 : r1;
}

function crop(arr, w, b) {
  const o = new Uint8ClampedArray(b.w * b.h);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) o[y * b.w + x] = arr[(b.y + y) * w + b.x + x];
  return o;
}

// Median colour of the plate area = plate background colour
function plateColor(px, w, b) {
  const R = [], G = [], B = [];
  for (let y = b.y; y < b.y + b.h; y += 2)
    for (let x = b.x; x < b.x + b.w; x += 2) { const i = (y * w + x) * 4; R.push(px[i]); G.push(px[i + 1]); B.push(px[i + 2]); }
  const med = (a) => Uint8Array.from(a).sort()[a.length >> 1];
  const r = med(R), g = med(G), bl = med(B);
  const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl), d = mx - mn;
  const v = mx / 255, sat = mx ? d / mx : 0;
  let hue = 0;
  if (d) hue = mx === r ? ((g - bl) / d) % 6 : mx === g ? (bl - r) / d + 2 : (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  let name, kind;
  if (v < 0.25) [name, kind] = ["Black", "Rental / self-drive vehicle"];
  else if (sat < 0.22) [name, kind] = ["White", "Private vehicle"];
  else if (hue >= 35 && hue <= 70 && sat > 0.35) [name, kind] = ["Yellow", "Commercial vehicle (taxi, truck)"];
  else if (hue >= 80 && hue <= 170 && sat > 0.25) [name, kind] = ["Green", "Electric vehicle"];
  else if (hue >= 190 && hue <= 260 && sat > 0.3) [name, kind] = ["Blue", "Diplomatic / foreign mission"];
  else [name, kind] = ["Unclear", "Could not decide from colour"];
  return { name, kind, rgb: `rgb(${r},${g},${bl})` };
}

export async function preprocess(src, offset = 0) {
  const img = await loadImage(src);
  const scale = Math.min(1, 1400 / img.width);
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;

  const n = w * h;
  const gray = new Uint8ClampedArray(n);
  const hist = new Array(256).fill(0);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const g = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
    gray[i] = g; hist[g]++; sum += g;
  }

  // Contrast stretch between the 1st and 99th percentile
  let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= n * 0.01) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc >= n * 0.01) { hi = i; break; } }
  const range = Math.max(1, hi - lo);
  const enh = gray.map((g) => Math.max(0, Math.min(255, ((g - lo) / range) * 255)));
  const { bin, t } = binarize(enh, offset);

  // One plate candidate: preview, colour, crop and the clean-letters images used for reading
  const buildCand = (box) => {
    const oc = document.createElement("canvas");
    oc.width = w; oc.height = h;
    const octx = oc.getContext("2d");
    octx.drawImage(img, 0, 0, w, h);
    octx.strokeStyle = "#f6c915"; octx.lineWidth = Math.max(3, w / 200);
    octx.strokeRect(box.x, box.y, box.w, box.h);
    const u = upscale(crop(enh, w, box), box.w, box.h, 800);
    const cb = binarize(u.arr, offset).bin, cc = cleanChars(cb, u.w, u.h);
    return {
      box, color: plateColor(px, w, box), detected: oc.toDataURL(),
      cropEnh: toURL(u.arr, u.w, u.h), cropThresh: toURL(cb, u.w, u.h),
      clean: cc ? [70, 80, 90, 100].map((t) => scaledURL(cc.arr, cc.w, cc.h, t, cc.hs)) : [],
      rowViews: cc && cc.rowArrs ? cc.rowArrs.map((r) => [70, 80, 90, 100].map((t) => scaledURL(r.arr, r.w, r.h, t, cc.hs))) : null,
      glyphs: cc ? cc.glyphs : [],
      glyphViews: cc ? cc.glyphImgs.map((g) => scaledURL(g.arr, g.w, g.h, 90, g.h)) : [],
      cleanView: cc ? scaledURL(cc.arr, cc.w, cc.h, 70, cc.hs) : null,
      vy: cc ? cc.vy : [], rows: cc ? cc.rows : 1,
    };
  };
  const cands = locate(enh, w, h).map(buildCand);
  // The photo may already be a tight crop of the plate, so always try the whole image last
  cands.push(buildCand({ x: 0, y: 0, w, h }));
  const bigK = w < 700 ? 3 : w < 1100 ? 2 : 1.4;

  const tc = document.createElement("canvas");
  tc.width = 120; tc.height = Math.round(120 * (h / w));
  tc.getContext("2d").drawImage(img, 0, 0, tc.width, tc.height);

  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < 256; i++) varSum += hist[i] * (i - mean) ** 2;

  return {
    original: src, gray: toURL(gray, w, h), enhanced: toURL(enh, w, h), thresh: toURL(bin, w, h),
    cands, buildCand, size: { w, h }, big: toURL(enh, w, h, bigK), bigK,
    thumb: tc.toDataURL("image/jpeg", 0.6), hist,
    stats: { size: `${img.width} × ${img.height}`, brightness: Math.round(mean), contrast: Math.round(Math.sqrt(varSum / n)), threshold: t },
  };
}
