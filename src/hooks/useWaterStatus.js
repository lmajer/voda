import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";

// Živý stav aktuálního ročníku Vody (waterEventInfo/current).
// status: "open" (nebo chybí) | "closed" | "archived"
export default function useWaterStatus() {
  const [state, setState] = useState({ loading: true, isOpen: false, info: {}, year: "" });

  useEffect(
    () =>
      onSnapshot(
        doc(db, "waterEventInfo", "current"),
        (snap) => {
          const info = snap.data() || {};
          setState({
            loading: false,
            isOpen: (info.status ?? "open") === "open",
            isArchived: (info.status ?? "archived") === "archived",
            info,
            year: (info.dateFrom || "").slice(0, 4),
          });
        },
        () => setState((s) => ({ ...s, loading: false }))
      ),
    []
  );

  return state;
}