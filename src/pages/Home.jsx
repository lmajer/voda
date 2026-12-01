import hero from "../assets/hero.jpg";
import useWaterStatus from "../hooks/useWaterStatus";
import "./Home.css";

export default function Home() {
  const { loading, names } = useWaterStatus();

  // "#Dekadence" nahoře, pod tím "Voda 2026 · 10. ročník".
  // Bez hashtagu je nahoře název a pod ním jen ročník.
  const heading = names.hashtag || names.name;
  const subheading = [names.hashtag ? names.name : "", names.editionLabel]
    .filter(Boolean)
    .join(" · ");

  // nbsp drží výšku karty, než se načtou data
  const blank = "\u00A0";

  return (
    <div className="home">
      <div className="hero" style={{ backgroundImage: `url(${hero})` }}>
        <div className="hero-overlay">
          <h1>{loading ? blank : heading || blank}</h1>
          <h2>{loading ? blank : subheading || blank}</h2>
          <p>Vltava nás volá. Jsi připraven?</p>
          <a href="/events" className="hero-btn">Zobraz akce 🛶</a>
        </div>
      </div>
    </div>
  );
}