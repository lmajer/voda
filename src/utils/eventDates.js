// Pomocné funkce pro akce (kolekce "events").
// Pole `date` se ukládá z <input type="date">, tedy jako text "RRRR-MM-DD".

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function todayString() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// Prošlá = má platné datum RRRR-MM-DD a to je před dneškem.
// Akce bez data nebo s datem v jiném formátu se NIKDY nepovažují za prošlé
// (aby se omylem nesmazala).
export function isPast(event) {
  return ISO_DATE.test(event?.date ?? "") && event.date < todayString();
}

export const isUpcoming = (event) => !isPast(event);

// Řazení od nejbližší akce; akce bez platného data jdou na konec.
export function byDate(a, b) {
  const ad = ISO_DATE.test(a?.date ?? "") ? a.date : "9999-12-31";
  const bd = ISO_DATE.test(b?.date ?? "") ? b.date : "9999-12-31";
  return ad.localeCompare(bd);
}

export function formatDate(date) {
  if (!ISO_DATE.test(date ?? "")) return date || "";
  const [y, m, d] = date.split("-").map(Number);
  return `${d}. ${m}. ${y}`;
}