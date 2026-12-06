// Indian plate formats: KA 01 AB 1234 (standard) and 22 BH 1234 AA (Bharat series)
const RE = /^([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})$/;
const BH = /^(\d{2})BH(\d{4})([A-Z]{1,2})$/;

const STATES = {
  AN: "Andaman & Nicobar", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam",
  BR: "Bihar", CH: "Chandigarh", CG: "Chhattisgarh", DL: "Delhi", GA: "Goa", GJ: "Gujarat",
  HR: "Haryana", HP: "Himachal Pradesh", JH: "Jharkhand", JK: "Jammu & Kashmir",
  KA: "Karnataka", KL: "Kerala", MH: "Maharashtra", MP: "Madhya Pradesh", MN: "Manipur",
  ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland", OD: "Odisha", PB: "Punjab",
  PY: "Puducherry", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu", TS: "Telangana",
  TR: "Tripura", UK: "Uttarakhand", UP: "Uttar Pradesh", WB: "West Bengal",
};

// A few well-known RTO offices. Add more as you like.
const RTO = {
  RJ01: "Ajmer", RJ02: "Alwar", RJ07: "Bikaner", RJ14: "Jaipur South (Jhalana)", RJ19: "Jodhpur",
  RJ20: "Kota", RJ45: "Jaipur North (Sahkar Marg)",
  KA01: "Bengaluru Central (Koramangala)", KA02: "Bengaluru West (Rajajinagar)",
  KA03: "Bengaluru East (Indiranagar)", KA04: "Bengaluru North (Yeshwanthpur)",
  KA05: "Bengaluru South (Jayanagar)", KA51: "Bengaluru South (Electronic City)",
  MH01: "Mumbai Central", MH02: "Mumbai West (Andheri)", MH12: "Pune", MH14: "Pimpri-Chinchwad",
};

const toDigit = { O: "0", Q: "0", I: "1", L: "1", S: "5", B: "8", Z: "2", G: "6" };
const toLetter = { 0: "O", 1: "I", 5: "S", 8: "B", 2: "Z", 6: "G" };

// Fix common OCR mix-ups (O/0, I/1, S/5, B/8) based on position in the plate
function fix(s) {
  const n = s.length;
  return s.split("").map((c, i) => {
    const letterSlot = i < 2 || (i >= 4 && i < n - 4);
    return letterSlot ? toLetter[c] || c : toDigit[c] || c;
  }).join("");
}

function find(raw) {
  // Prefer the window that needs the fewest look-alike corrections and drops the fewest characters
  let best = null;
  for (const n of [10, 9, 11])
    for (let s = 0; s + n <= raw.length; s++) {
      const part = raw.slice(s, s + n), c = fix(part);
      if (!RE.test(c)) continue;
      const changes = [...part].filter((ch, i) => ch !== c[i]).length;
      const cost = changes + 1.5 * (raw.length - n); // dropping characters is not free
      if (!best || cost < best.cost) best = { c, cost };
    }
  if (best) return best.c;
  for (let s = 0; s + 10 <= raw.length; s++) {
    const c = raw.slice(s, s + 10);
    if (BH.test(c)) return c;
  }
  return null;
}

export function analyze(text) {
  const raw = (text || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const hit = find(raw);
  if (!hit) return { raw, plate: raw, formatted: raw || "NO TEXT", valid: false };

  const b = hit.match(BH);
  if (b)
    return {
      raw, plate: hit, valid: true, formatted: `${b[1]} BH ${b[2]} ${b[3]}`,
      state: "Bharat series (valid across India)", stateCode: "BH",
      year: "20" + b[1], series: b[3], number: b[2], rtoName: "Not tied to one RTO",
    };

  const m = hit.match(RE);
  return {
    raw, plate: hit, valid: true, formatted: `${m[1]} ${m[2]} ${m[3]} ${m[4]}`,
    state: STATES[m[1]] || "Unknown state code", stateCode: m[1],
    rto: m[1] + m[2], rtoName: RTO[m[1] + m[2]] || "Not in the built-in list",
    series: m[3], number: m[4],
  };
}

// OCR often returns several lines: check each line, then all lines joined
export function analyzeLines(text) {
  const lines = (text || "").split("\n").filter((l) => l.trim());
  const all = [...lines.map(analyze), analyze(lines.join(""))];
  return all.find((a) => a.valid) || all.reduce((b, a) => (a.raw.length > b.raw.length ? a : b));
}

// Combine several readings of the same plate: vote letter by letter, then
// confidence = share of readings that agree with the winning plate.
export function vote(reads) {
  const valid = reads.filter((r) => r.valid);
  if (!valid.length) return null;
  const lens = {};
  valid.forEach((r) => { lens[r.plate.length] = (lens[r.plate.length] || 0) + 1; });
  const L = +Object.keys(lens).sort((a, b) => lens[b] - lens[a])[0];
  const same = valid.filter((r) => r.plate.length === L);
  let cons = "";
  for (let i = 0; i < L; i++) {
    const t = {};
    same.forEach((r) => { t[r.plate[i]] = (t[r.plate[i]] || 0) + 1; });
    cons += Object.keys(t).sort((a, b) => t[b] - t[a])[0];
  }
  let out = analyze(cons);
  if (!out.valid) out = same[0];
  const agree = reads.filter((r) => r.valid && r.plate === out.plate).length;
  return { ...out, confidence: Math.round((100 * agree) / reads.length) };
}

// Use the shape test for V/Y (see process.js) to correct the OCR's V/Y/U/W letter.
export function applyVY(res, vy) {
  if (!res.valid || !vy || !vy.length) return res;
  const p = res.plate.split("");
  for (const { pos, cls } of vy) {
    const i0 = Math.floor(pos * p.length);
    for (const i of [i0, i0 - 1, i0 + 1])
      if (i >= 0 && i < p.length && "VYUW".includes(p[i])) { p[i] = cls; break; }
  }
  const a = analyze(p.join(""));
  return a.valid ? { ...res, ...a } : res;
}

// Count the holes in each glyph (0, 6, 9 have one; 8 has two; 5 and 7 have none) to settle
// digit confusions such as 9 read as S/5, or 5 read as 9.
export function applyHoles(res, glyphs) {
  if (!res.valid || !glyphs || glyphs.length !== res.plate.length) return res;
  const p = res.plate.split(""), n = p.length;
  p.forEach((ch, i) => {
    if (!(i === 2 || i === 3 || i >= n - 4)) return;
    const g = glyphs[i];
    if ((ch === "5" || ch === "3") && g.holes === 1) p[i] = g.hy < 0.5 ? "9" : "6";
    else if (ch === "9" && g.holes === 0) p[i] = "5";
  });
  const a = analyze(p.join(""));
  return a.valid ? { ...res, ...a } : res;
}

// Character-by-character voting. We know how many characters the plate has (n), so every reading
// votes for each position; readings of the whole line are lined up from the start (first 4 characters)
// and from the end (last 4 digits), and single-character readings (weighted double) fill in the rest.
export function charVote(reads, glyphChars) {
  const n = glyphChars.length;
  if (n < 8 || n > 11) return null;
  const votes = Array.from({ length: n }, () => ({}));
  const add = (i, ch, wgt) => { if (ch) votes[i][ch] = (votes[i][ch] || 0) + wgt; };
  const lines = reads.filter((r) => r.valid);
  for (const r of lines) {
    const L = r.plate.length;
    for (let i = 0; i < n; i++) {
      if (L === n) add(i, r.plate[i], 1);
      else if (i < 4) add(i, r.plate[i], 1);
      else if (i >= n - 4) add(i, r.plate[L - (n - i)], 1);
    }
  }
  glyphChars.forEach((chars, i) => chars.forEach((ch) => add(i, ch, 2)));
  let plate = "", share = 0;
  for (let i = 0; i < n; i++) {
    const e = Object.entries(votes[i]).sort((a, b) => b[1] - a[1]);
    if (!e.length) return null;
    const total = e.reduce((s, x) => s + x[1], 0);
    plate += e[0][0]; share += e[0][1] / total;
  }
  const a = analyze(plate);
  return a.valid ? { ...a, confidence: Math.round((100 * share) / n) } : null;
}

// Edit distance: how many single-character changes turn a into b
export function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Last resort for plates that are not in an Indian format: if the readings agree on the same
// plain text, show it as it is.
export function genericVote(reads) {
  const raws = reads.map((r) => r.raw).filter((t) => t.length >= 5 && t.length <= 12);
  if (!raws.length) return null;
  const lens = {};
  raws.forEach((t) => { lens[t.length] = (lens[t.length] || 0) + 1; });
  const L = +Object.keys(lens).sort((a, b) => lens[b] - lens[a])[0];
  const same = raws.filter((t) => t.length === L);
  let cons = "";
  for (let i = 0; i < L; i++) {
    const t = {};
    same.forEach((r) => { t[r[i]] = (t[r[i]] || 0) + 1; });
    cons += Object.keys(t).sort((a, b) => t[b] - t[a])[0];
  }
  const agree = raws.filter((t) => t === cons).length;
  return { raw: cons, plate: cons, formatted: cons, valid: false, generic: true, confidence: Math.round((100 * agree) / reads.length) };
}
