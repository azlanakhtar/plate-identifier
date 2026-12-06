import { Link } from "react-router-dom";

const features = [
  ["Enhancement pipeline", "Grayscale, contrast stretch and adaptive thresholding, shown step by step."],
  ["Plate reading", "Reads one-row and two-row plates, each character on its own, with fixes for O/0 and I/1 mix-ups."],
  ["Format check", "Validates the plate pattern and shows the issuing state."],
  ["Histogram and stats", "Brightness, contrast and tonal distribution of every photo."],
  ["Scan history", "Recent scans are kept on your device. Export them as CSV."],
  ["Private by design", "Nothing is uploaded. Every step runs inside your browser."],
];

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="hero-in">
          <div>
            <h1>Read any number plate from a photo.</h1>
            <p>PlateScan cleans up the image, reads the characters and checks the result against the registration format. All in your browser.</p>
            <div className="row">
              <Link to="/dashboard" className="btn primary">Scan a plate</Link>
              <Link to="/about" className="btn ghost">How it works</Link>
            </div>
          </div>
          <div className="plate-demo" aria-hidden="true">
            <div className="plate"><span className="plate-ind">IND</span><span className="plate-txt">KA 01 AB 1234</span></div>
            <div className="plate-cap">Detected · Karnataka · valid format</div>
          </div>
        </div>
      </section>

      <main className="wrap">
        <h2>What you can do</h2>
        <div className="feat">
          {features.map(([t, d]) => (
            <div key={t}><h3>{t}</h3><p>{d}</p></div>
          ))}
        </div>

        <h2>How a scan works</h2>
        <ol className="steps">
          <li><b>Upload</b> a close photo of the plate.</li>
          <li><b>Enhance</b> the image and adjust the threshold if the text is faint.</li>
          <li><b>Identify</b> the plate and review the result and confidence.</li>
          <li><b>Copy or download</b> the result. It is saved to History.</li>
        </ol>
      </main>
    </>
  );
}
