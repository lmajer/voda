import { useState, useEffect, useMemo } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { round2 } from "../utils/money";

const millis = (t) => t.createdAt?.toMillis?.() ?? 0;

// Živě načítá záznamy pokladny. Stav pokladny = součet všech záznamů (signedAmount).
// `rows` jsou záznamy od nejnovějšího, každý se zůstatkem po transakci.
// `forbidden` je true, pokud přihlášený účet do pokladny nesmí (rules).
export default function useTreasury(user) {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    if (!user) {
      setTransactions([]);
      setForbidden(false);
      setLoading(true);
      return undefined;
    }

    return onSnapshot(
      collection(db, "treasuryTransactions"),
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
        );
        setForbidden(false);
        setLoading(false);
      },
      (err) => {
        console.error("Načtení pokladny selhalo:", err);
        setForbidden(err.code === "permission-denied");
        setLoading(false);
      }
    );
  }, [user]);

  const { balance, rows } = useMemo(() => {
    const asc = [...transactions].sort((a, b) => millis(a) - millis(b));
    let running = 0;
    const withBalance = asc.map((t) => {
      running = round2(running + (t.signedAmount ?? 0));
      return { ...t, balanceAfter: running };
    });
    return { balance: running, rows: withBalance.reverse() };
  }, [transactions]);

  return { balance, rows, loading, forbidden };
}