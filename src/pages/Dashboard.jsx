import { useState, useEffect } from "react";
import Tesseract from "tesseract.js";
import { useImage } from "../ImageContext";
import { preprocess } from "../utils/process";
import { analyze, analyzeLines, vote, charVote, genericVote, lev, applyVY, applyHoles } from "../utils/plate";

const TABS = [["detected", "Detected plate"], ["cropEnh", "Plate crop"], ["cleanView", "Characters"], ["original", "Original"], ["gray", "Grayscale"], ["enhanced", "Enhanced"], ["thresh", "Binary"]];
const score = (a) => (a.valid ? 1000 : 0) + a.confidence;

function Hist({ h }) {
  const b = Array.from({ length: 64 }, (_, i) => h.slice(i * 4, i * 4 + 4).reduce((a, c) => a + c, 0));
  const m = Math.max(...b) || 1;
  return (
    <svg viewBox="0 0 256 80" className="hist" preserveAspectRatio="none" role="img" aria-label="Brightness histogram">
      {b.map((v, i) => <rect key={i} x={i * 4} y={80 - (v / m) * 78} width="3" height={(v / m) * 78} />)}
    </svg>
  );
}

export default function Dashboard() {
  const { image, setImage, addHistory } = useImage();
  const [offset, setOffset] = useState(0);
  const [res, setRes] = useState(null);
  const [tab, setTab] = useState("detected");
  const [sel, setSel] = useState(0);
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [drag, setDrag] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!image) { setRes(null); return; }
    let live = true;
    preprocess(image, offset).then((r) => { if (live) { setRes(r); setSel(0); } }).catch(() => setError("Could not read that image."));
    return () => { live = false; };
  }, [image, offset]);

  const load = (f) => {
    if (!f || !f.type.startsWith("image/")) { setError("Choose an image file (JPG, PNG or WebP)."); return; }
    setError(""); setOut(null); setTab("detected"); setOffset(0);
    setImage(URL.createObjectURL(f));
  };
  const clear = () => { setImage(null); setOut(null); setError(""); };

  const run = async () => {
    setBusy(true); setError(""); setProgress(0); setOut(null);
    try {
      // Step 1: read the plate regions found from edges. Step 2 (if needed): find the plate by reading text.
      let all = [...res.cands], cur = 0, best = null, allReads = [], total = all.length * 33 + 14;
      const worker = await Tesseract.createWorker("eng", 1, {
        logger: (m) => m.status === "recognizing text" && setProgress(Math.min(0.99, (cur + m.progress) / total)),
      });
      const read = async (url, psm = "7") => {
        await worker.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", tessedit_pageseg_mode: psm });
        const { data } = await worker.recognize(url);
        cur++;
        return analyzeLines(data.text);
      };
      const tryCands = async (list, offsetIdx) => {
        for (let j = 0; j < list.length; j++) {
          const c = list[j], reads = [];
          for (const u of [...c.clean, c.cropEnh]) reads.push(await read(u, c.rows === 2 ? "6" : "7"));
          // Two-row plates: also read each row on its own, then join the rows
          if (c.rowViews)
            for (let k = 0; k < c.rowViews[0].length; k++) {
              const top = await read(c.rowViews[0][k]), bottom = await read(c.rowViews[1][k]);
              reads.push(analyze(top.raw + bottom.raw));
            }
          allReads.push(...reads);
          // Then read every character on its own: letters only in letter spots, digits only in digit spots
          let glyphChars = null;
          const n = c.glyphViews.length;
          if (n >= 8 && n <= 11) {
            glyphChars = [];
            for (let g = 0; g < n; g++) {
              const wl = g < 2 || (g >= 4 && g < n - 4) ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "0123456789", chars = [];
              for (const psm of ["8", "13"]) {
                await worker.setParameters({ tessedit_char_whitelist: wl, tessedit_pageseg_mode: psm });
                const { data } = await worker.recognize(c.glyphViews[g]);
                cur++;
                chars.push(((data.text || "").toUpperCase().replace(/[^A-Z0-9]/g, ""))[0] || "");
              }
              glyphChars.push(chars);
            }
          }
          const rc = glyphChars && charVote(reads, glyphChars), rv = vote(reads);
          // trust the character-level result only if it stays close to the whole-line readings
          const r0 = rc && (!rv || lev(rc.plate, rv.plate) <= 2) ? rc : rv;
          const r = r0 && applyHoles(applyVY(r0, c.vy), c.glyphs);
          if (r) {
            const a = { ...r, ci: offsetIdx + j };
            if (!best || score(a) > score(best)) best = a;
            if (r.confidence >= 70) return;
          }
        }
      };
      await tryCands(all, 0);

      if (!best || best.confidence < 70) {
        const finder = await Tesseract.createWorker("eng");
        await finder.setParameters({ tessedit_pageseg_mode: "11" });
        const { data } = await finder.recognize(res.big, {}, { blocks: true, text: true });
        await finder.terminate();
        const words = data.words || (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
        const k = res.bigK, { w: W, h: H } = res.size;
        const extra = words
          .map((wd) => ({ raw: (wd.text || "").toUpperCase().replace(/[^A-Z0-9]/g, ""), b: wd.bbox }))
          .filter((x) => x.raw.length >= 8 && x.raw.length <= 11 && (x.raw.match(/\d/g) || []).length >= 3 && (x.raw.match(/[A-Z]/g) || []).length >= 2)
          .sort((p, q) => Number(analyze(q.raw).valid) - Number(analyze(p.raw).valid))
          .slice(0, 3)
          .map(({ b }) => {
            const bw = (b.x1 - b.x0) / k, bh = (b.y1 - b.y0) / k;
            const x = Math.max(0, Math.round(b.x0 / k - bw * 0.06)), y = Math.max(0, Math.round(b.y0 / k - bh * 0.2));
            return res.buildCand({ x, y, w: Math.min(W - x, Math.round(bw * 1.12)), h: Math.min(H - y, Math.round(bh * 1.4)) });
          });
        if (extra.length) {
          const start = all.length;
          all = [...all, ...extra];
          setRes((r) => ({ ...r, cands: all }));
          await tryCands(extra, start);
        }
      }
      if (!best) {
        // Not an Indian format? If the readings still agree on the same text, show that text.
        const g = genericVote(allReads);
        if (g && g.confidence >= 50) best = { ...g, ci: -1 };
      }
      if (!best) best = { raw: "", plate: "", formatted: "NOT FOUND", valid: false, confidence: 0, ci: -1 };
      await worker.terminate();
      const win = all[best.ci];
      if (win) setSel(best.ci);
      const o = { ...best, colorName: win?.color.name, category: win?.color.kind, colorRgb: win?.color.rgb };
      setOut(o);
      addHistory({ ...o, thumb: res.thumb });
        } catch (e) {
      console.error(e);
      setError("Recognition failed: " + (e && e.message ? e.message : String(e)));
    }
    setBusy(false);
  };

  const cand = res?.cands?.[sel];

  const rows = out && [
    ["Registration number", out.formatted],
    ["Registered state", out.state || "Unknown"],
    out.year ? ["Registration year", out.year] : ["RTO code", out.rto || "—"],
    ["RTO office", out.rtoName || "—"],
    ["Series letters", out.series || "—"],
    ["Unique number", out.number || "—"],
    ["Plate colour", out.colorName || "—"],
    ["Vehicle category", out.category || "—"],
    ["Confidence", out.confidence + "%"],
  ];

  const copy = () => navigator.clipboard.writeText(out.plate).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  const download = () => {
    const txt = "PLATESCAN REPORT\n" + rows.map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([txt], { type: "text/plain" }));
    a.download = `plate-${out.plate || "result"}.txt`;
    a.click();
  };

  if (!image)
    return (
      <div>
        <h2>Scanner</h2>
        <label
          className={"drop" + (drag ? " on" : "")}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); load(e.dataTransfer.files[0]); }}
        >
          <input type="file" accept="image/*" onChange={(e) => load(e.target.files[0])} hidden />
          <strong>Drop a plate photo here</strong>
          <span>or click to choose a file</span>
          <small>JPG, PNG or WebP. Nothing is uploaded: the photo stays in your browser.</small>
        </label>
        <div className="tips">
          <h3>For the best result</h3>
          <ul>
            <li>Get close, so the plate fills a good part of the photo.</li>
            <li>Shoot straight at the plate, not from a steep angle.</li>
            <li>Avoid glare and shadows across the letters.</li>
            <li>If it fails, crop the photo tightly around the plate and try again.</li>
          </ul>
        </div>
        {error && <p className="err">{error}</p>}
      </div>
    );

  return (
    <div>
      <div className="bar">
        <h2>Scanner</h2>
        <button className="btn ghost sm" onClick={clear}>Replace image</button>
      </div>
      {error && <p className="err">{error}</p>}

      <div className="split">
        <section className="panel">
          <div className="tabs" role="tablist">
            {TABS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>
          <div className="view">{res ? <img src={tab === "detected" ? cand?.detected || res.original : tab === "cropEnh" ? cand?.cropEnh || res.enhanced : tab === "cleanView" ? cand?.cleanView || cand?.cropThresh || res.thresh : res[tab]} alt={tab} /> : <p>Processing…</p>}</div>
          {res && !res.cands.length && <p className="hint">No plate region found, so the whole photo will be read.</p>}
          <div className="ctrl">
            <label>
              Threshold sensitivity <b>{offset > 0 ? "+" : ""}{offset}</b>
              <input type="range" min="-60" max="60" value={offset} onChange={(e) => setOffset(+e.target.value)} />
            </label>
          </div>
        </section>

        <aside className="panel">
          <button className="btn primary full" onClick={run} disabled={busy || !res}>
            {busy ? `Reading… ${Math.round(progress * 100)}%` : "Identify plate"}
          </button>
          {busy && <div className="prog"><i style={{ width: progress * 100 + "%" }} /></div>}

          {out && (
            <div className="result">
              <div className="plate"><span className="plate-ind">IND</span><span className="plate-txt">{out.formatted}</span></div>
              <div className="row wrapr">
                <span className={"chip " + (out.valid ? "ok" : "warn")}>{out.valid ? "Valid format" : "Format not matched"}</span>
                {out.state && <span className="chip">{out.state}</span>}
              </div>
              {!out.valid && <p className="hint">{out.generic ? "Read as plain text: it does not match an Indian registration format." : "No plate text was found with enough agreement. Try a closer photo, crop around the plate, or move the sensitivity slider."}</p>}
              <div className="stats">
                <h3>Plate details</h3>
                <p className="hint">Confidence is how many of the separate readings of this plate agree.</p>
                <dl>
                  {rows.map(([k, v]) => (<><dt key={k}>{k}</dt><dd>{k === "Plate colour" && out.colorRgb && <i className="sw" style={{ background: out.colorRgb }} />}{v}</dd></>))}
                </dl>
              </div>
              <div className="row">
                <button className="btn ghost sm" onClick={copy}>{copied ? "Copied" : "Copy plate"}</button>
                <button className="btn ghost sm" onClick={download}>Download report</button>
              </div>
            </div>
          )}

          {res && (
            <div className="stats">
              <h3>Image analysis</h3>
              <dl>
                <dt>Size</dt><dd>{res.stats.size}</dd>
                <dt>Brightness</dt><dd>{res.stats.brightness} / 255</dd>
                <dt>Contrast</dt><dd>{res.stats.contrast}</dd>
                <dt>Threshold</dt><dd>{res.stats.threshold}</dd>
              </dl>
              <Hist h={res.hist} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
