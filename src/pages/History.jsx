import { Link } from "react-router-dom";
import { useImage } from "../ImageContext";

export default function History() {
  const { history, clearHistory } = useImage();

  const exportCsv = () => {
    const rows = [["Time", "Plate", "Valid", "State", "Confidence"],
      ...history.map((h) => [new Date(h.id).toLocaleString(), h.plate, h.valid ? "yes" : "no", h.state || "", h.confidence + "%"])];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "plate-history.csv";
    a.click();
  };

  return (
    <div>
      <div className="bar">
        <h2>Scan history</h2>
        {history.length > 0 && (
          <div className="row">
            <button className="btn ghost sm" onClick={exportCsv}>Export CSV</button>
            <button className="btn ghost sm" onClick={clearHistory}>Clear history</button>
          </div>
        )}
      </div>
      {history.length === 0 ? (
        <div className="empty">
          <p>No scans yet. Scan a plate and it will appear here.</p>
          <Link to="/dashboard" className="btn primary">Scan a plate</Link>
        </div>
      ) : (
        <div className="hist-list">
          {history.map((h) => (
            <div className="hrow" key={h.id}>
              <img src={h.thumb} alt="" />
              <div>
                <div className="mini-plate">{h.formatted}</div>
                <small>{new Date(h.id).toLocaleString()}</small>
              </div>
              <span className={"chip " + (h.valid ? "ok" : "warn")}>{h.valid ? h.state : "Unverified"}</span>
              <span className="conf">{h.confidence}%</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
