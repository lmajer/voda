import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebase";
import { getWaterNames } from "../utils/waterNames";

// Živý stav aktuálního ročníku Vody (waterEventInfo/current).
// status: "open" (nebo chybí) | "closed" | "archived"
export default function useWaterStatus() {
  const [state, setState] = useState({
    loading: true,
    isOpen: false,
    info: {},
    year: "",
    names: getWaterNames({}),
  });

  useEffect(
    () =>
      onSnapshot(
        doc(db, "waterEventInfo", "current"),
        (snap) => {
          const info = snap.data() || {};
          setState({
            loading: false,
            isOpen: (info.status ?? "open") === "open",
            info,
            year: (info.dateFrom || "").slice(0, 4),
            names: getWaterNames(info),
          });
        },
        () => setState((s) => ({ ...s, loading: false }))
      ),
    []
  );

  return state;
}