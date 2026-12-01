import { useState } from "react";
import { Link } from "react-router-dom";
import useWaterBranding from "../hooks/useWaterBranding";
import defaultLogo from "../assets/logo.jpg";
import "./Navbar.css";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  // Načítá info o Vodě živě a zároveň nastavuje titulek a ikonu záložky prohlížeče.
  const { loading, info, names } = useWaterBranding();

  const logoUrl = info.logoUrl || defaultLogo;
  const title = loading ? "" : names.fullTitle || "Voda";

  const closeMenu = () => setMenuOpen(false);

  return (
    <nav className="navbar">
      <div className="navbar-logo">
        <img src={logoUrl} alt="Logo" />
        <span>{title}</span>
      </div>

      <button
        className="navbar-toggle"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Menu"
      >
        ☰
      </button>

      <div className={`navbar-links ${menuOpen ? "open" : ""}`}>
        <Link to="/" onClick={closeMenu}>Domů</Link>
        <Link to="/events" onClick={closeMenu}>Akce</Link>
        <Link to="/past-events" onClick={closeMenu}>Minulé vody</Link>
        <Link to="/voda-detail" onClick={closeMenu}>Info k vodě</Link>
        <Link to="/voda-sign-up" onClick={closeMenu}>Přihlášení na vodu</Link>
        <Link to="/tents" onClick={closeMenu}>Stany</Link>
      </div>
    </nav>
  );
}