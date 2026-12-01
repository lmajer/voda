// Pomocné funkce pro částky a platby na Vodu.

export const round2 = (n) => Math.round(n * 100) / 100;

export const formatCzk = (n) => {
  const value = Number(n) || 0;
  return value.toLocaleString("cs-CZ", {
    style: "currency",
    currency: "CZK",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
};

// Stav platby přihlášky: "none" | "full" | "partial".
// Starší záznamy mají jen `paid: true/false`, ty se berou jako celá / žádná platba.
export function paymentStatusOf(signup) {
  if (signup?.paymentStatus) return signup.paymentStatus;
  return signup?.paid ? "full" : "none";
}

// Kolik z této přihlášky je už zapsáno v pokladně.
// U starších záznamů (jen paid: true) se bere jako zaplacená celá cena. Předpokládá se,
// že počáteční stav pokladny už tyto platby obsahuje.
export function recordedAmount(signup, price) {
  if (typeof signup?.paidAmount === "number") return signup.paidAmount;
  return signup?.paid ? Number(price) || 0 : 0;
}

export function paymentLabel(signup) {
  const status = paymentStatusOf(signup);
  if (status === "full") return "✅ Celé";
  if (status === "partial") return `🟡 Část (${formatCzk(signup?.paidAmount ?? 0)})`;
  return "❌ Ne";
}