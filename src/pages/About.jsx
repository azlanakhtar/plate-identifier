export default function About() {
  return (
    <div className="prose">
      <h2>About PlateScan</h2>
      <p>PlateScan is an image processing project that reads vehicle registration plates from photos. The whole pipeline runs in your browser, so photos are never uploaded to a server.</p>
      <h3>How it works</h3>
      <ol>
        <li>Resize the photo, convert it to grayscale and stretch the contrast.</li>
        <li>Find plate candidates: strong vertical edges are joined into blobs with a plate-like shape. If that fails, the text in the photo is searched for plate-like words.</li>
        <li>Threshold the plate with Otsu's method (adjustable), remove the frame and pick out each character, in one or two rows.</li>
        <li>Read the plate several ways with Tesseract OCR, then read each character on its own with letters-only or digits-only rules.</li>
        <li>Vote character by character. Shape checks (holes in digits, V versus Y) settle look-alikes.</li>
        <li>Check the result against the registration format and decode the state, RTO code and series.</li>
      </ol>
      <h3>What it supports</h3>
      <p>Single-row and two-row plates, white, yellow, green and black plates, and Bharat (BH) series. Indian plates are validated and decoded. Other plates are shown as plain text when the readings agree.</p>
      <h3>Limitations</h3>
      <p>Accuracy depends on the photo. Close, straight, sharp and well-lit plates work best. Stylised or decorative fonts, motion blur and steep angles can cause mistakes. Owner details are private government data and are not available. Results must not be used for legal or enforcement purposes.</p>
    </div>
  );
}
