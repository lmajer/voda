import { db } from "../firebase";
import { collection, doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { round2, formatCzk, paymentStatusOf, recordedAmount } from "../utils/money";

// Nastaví platbu přihlášky na Vodu a ve STEJNÉ transakci zapíše rozdíl do pokladny.
//  - status "full":    cílová částka = cena z Info o Vodě
//  - status "partial": cílová částka = partialAmount
//  - status "none":    cílová částka = 0
// Do pokladny se zapíše jen rozdíl proti tomu, co už je u přihlášky zapsané
// (doplatek = příjem, snížení nebo zrušení platby = záporný záznam "Úprava platby").
export async function setWaterPayment({ signupId, status, partialAmount, price, userEmail }) {
  if (!["none", "full", "partial"].includes(status)) {
    throw new Error("Neplatný stav platby.");
  }

  const priceNum = Number(price);
  let target = 0;

  if (status === "full") {
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      throw new Error("U Vody není nastavená cena (záložka Info o Vodě v adminu).");
    }
    target = round2(priceNum);
  } else if (status === "partial") {
    target = round2(Number(partialAmount));
    if (!Number.isFinite(target) || target <= 0) {
      throw new Error("Zadej částku větší než 0.");
    }
  }

  const signupRef = doc(db, "waterSignups", signupId);
  const txRef = doc(collection(db, "treasuryTransactions"));

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(signupRef);
    if (!snap.exists()) throw new Error("Přihláška už neexistuje.");

    const signup = snap.data();
    const current = round2(recordedAmount(signup, priceNum));
    const delta = round2(target - current);

    // nic se nemění
    if (delta === 0 && paymentStatusOf(signup) === status) return { delta: 0 };

    tx.update(signupRef, {
      paymentStatus: status,
      paidAmount: target,
      paid: status === "full",
      paymentUpdatedAt: serverTimestamp(),
      paymentUpdatedBy: userEmail,
    });

    if (delta !== 0) {
      const who = `${signup.shirtName || "?"} (${signup.email || "bez e-mailu"})`;
      let comment;
      if (delta > 0) {
        comment =
          current > 0
            ? `Doplatek na Vodu – ${who}: celkem ${formatCzk(target)}`
            : `Platba na Vodu – ${who}: ${status === "full" ? "celá částka" : "část"}`;
      } else {
        comment = `Úprava platby na Vodu – ${who}: ${formatCzk(current)} → ${formatCzk(target)}`;
      }

      tx.set(txRef, {
        type: delta > 0 ? "income" : "expense",
        amount: Math.abs(delta),
        signedAmount: delta,
        comment: comment.slice(0, 300),
        signupId,
        createdAt: serverTimestamp(),
        createdBy: userEmail,
      });
    }

    return { delta };
  });
}