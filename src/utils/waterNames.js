// Název Vody se skládá z hashtagu (#Dekadence), názvu (Voda 2026) a ročníku (10).
// Starší dokument waterEventInfo/current má v `title` všechno dohromady
// ("#Dekadence - Voda 2026"), tak se při čtení rozdělí.

const LEGACY_TITLE = /^\s*(#\S+)\s*[-–—]\s*(.+?)\s*$/;

export function normalizeHashtag(value) {
  const cleaned = String(value ?? "").trim().replace(/\s+/g, "");
  if (!cleaned) return "";
  return cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
}

export function getWaterNames(info = {}) {
  let hashtag = normalizeHashtag(info.hashtag);
  let name = String(info.title ?? "").trim();

  if (!hashtag) {
    const match = name.match(LEGACY_TITLE);
    if (match) {
      hashtag = match[1];
      name = match[2];
    }
  }

  const n = Number(info.edition);
  const edition = Number.isInteger(n) && n > 0 ? n : null;

  return {
    hashtag, // "#Dekadence"
    name, // "Voda 2026"
    edition, // 10 nebo null
    editionLabel: edition ? `${edition}. ročník` : "", // "10. ročník"
    fullTitle: [hashtag, name].filter(Boolean).join(" - "), // "#Dekadence - Voda 2026"
  };
}

// Pro formulář v adminu: starý společný název rozdělí do polí hashtag a title.
export function withNames(info = {}) {
  const names = getWaterNames(info);
  return { ...info, hashtag: names.hashtag, title: names.name };
}