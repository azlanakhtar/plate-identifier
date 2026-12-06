import { Routes, Route, NavLink, Link } from "react-router-dom";
import Home from "./pages/Home";
import Dashboard from "./pages/Dashboard";
import History from "./pages/History";
import About from "./pages/About";

export default function App() {
  return (
    <>
      <header className="nav">
        <div className="nav-in">
          <Link to="/" className="brand"><span className="brand-mark">PS</span>PlateScan</Link>
          <nav>
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/dashboard">Scanner</NavLink>
            <NavLink to="/history">History</NavLink>
            <NavLink to="/about">About</NavLink>
          </nav>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/dashboard" element={<main className="wrap"><Dashboard /></main>} />
        <Route path="/history" element={<main className="wrap"><History /></main>} />
        <Route path="/about" element={<main className="wrap"><About /></main>} />
      </Routes>
      <footer className="foot">PlateScan · Educational image processing project · Images are processed in your browser</footer>
    </>
  );
}
