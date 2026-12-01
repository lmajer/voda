import { useState, useEffect, useMemo } from "react";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { collection, doc, getDoc, onSnapshot, addDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "../firebase";
import useWaterStatus from "../hooks/useWaterStatus";
import useTreasury from "../hooks/useTreasury";
import { setWaterPayment } from "../services/treasury";
import { round2, formatCzk, paymentStatusOf, recordedAmount } from "../utils/money";
import "./Comodore.css";

const TRANSPORT = {
  vlak: "Vlak tam i zpět",
  vlakTam: "Vlak jen tam",
  vlakZpet: "Vlak jen zpět",
  vlastní: "Vlastní doprava",
};

const formatDateTime = (t) => {
  const d = t.createdAt?.toDate?.();
  if (!d) return "—";
  return `${d.toLocaleDateString("cs-CZ")} ${d.toLocaleTimeString("cs-CZ", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
};

export default function Comodore() {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  // checking | granted | denied | error  (zjišťuje se podle pravidel databáze)
  const [access, setAccess] = useState("checking");

  const { info, year } = useWaterStatus();
  const allowedUser = access === "granted" ? user : null;
  const price = Number(info?.price);
  const { balance, rows, loading: loadingTx, forbidden } = useTreasury(allowedUser);

  // odečtení z pokladny
  const [amount, setAmount] = useState("");
  const [comment, setComment] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  // přihlášky na Vodu a jejich platby
  const [signups, setSignups] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [payError, setPayError] = useState("");

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Pokladník smí číst dokument treasuryAccess/check, ostatní účty (i admin) ne.
  // Rozhoduje tedy databáze, ne seznam e-mailů v kódu.
  useEffect(() => {
    if (!user) {
      setAccess("checking");
      return undefined;
    }
    let cancelled = false;
    setAccess("checking");
    getDoc(doc(db, "treasuryAccess", "check"))
      .then(() => {
        if (!cancelled) setAccess("granted");
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Ověření oprávnění selhalo:", err);
        setAccess(err.code === "permission-denied" ? "denied" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!allowedUser) {
      setSignups([]);
      return undefined;
    }
    return onSnapshot(
      collection(db, "waterSignups"),
      (snap) => setSignups(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (err) => console.error("Načtení přihlášek selhalo:", err)
    );
  }, [allowedUser]);

  const sortedSignups = useMemo(
    () => [...signups].sort((a, b) => (a.shirtName || "").localeCompare(b.shirtName || "", "cs")),
    [signups]
  );

  const collected = useMemo(
    () => round2(signups.reduce((sum, s) => sum + recordedAmount(s, price), 0)),
    [signups, price]
  );

  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, email, password);
      setLoginError("");
    } catch {
      setLoginError("Špatný e-mail nebo heslo.");
    }
  };

  // --- odečtení z pokladny ---
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    const value = round2(Number(amount));
    const text = comment.trim();

    if (!Number.isFinite(value) || value <= 0) {
      setFormError("Zadej částku větší než 0.");
      return;
    }
    if (!text) {
      setFormError("Napiš, za co se platilo.");
      return;
    }
    if (value > balance) {
      setFormError("Částka je vyšší než aktuální stav pokladny.");
      return;
    }
    if (
      !confirm(
        `Odečíst ${formatCzk(value)} z pokladny?\n\n„${text}“\n\nZáznam už nepůjde smazat ani upravit.`
      )
    ) {
      return;
    }

    setSaving(true);
    try {
      await addDoc(collection(db, "treasuryTransactions"), {
        type: "expense",
        amount: value,
        signedAmount: -value,
        comment: text,
        createdAt: serverTimestamp(),
        createdBy: user.email,
      });
      setAmount("");
      setComment("");
    } catch (err) {
      console.error(err);
      setFormError(
        err.code === "permission-denied"
          ? "Nemáš oprávnění zapisovat do pokladny."
          : "Uložení se nepovedlo, zkus to znovu."
      );
    } finally {
      setSaving(false);
    }
  };

  // --- platby přihlášek ---
  const savedDraft = (s) => {
    const status = paymentStatusOf(s);
    return { status, amount: status === "partial" ? String(s.paidAmount ?? "") : "" };
  };
  const draftOf = (s) => drafts[s.id] ?? savedDraft(s);

  const isDirty = (s) => {
    const d = draftOf(s);
    if (d.status !== paymentStatusOf(s)) return true;
    return d.status === "partial" && round2(Number(d.amount)) !== round2(s.paidAmount ?? 0);
  };

  const updateDraft = (s, patch) =>
    setDrafts((prev) => ({ ...prev, [s.id]: { ...draftOf(s), ...patch } }));

  const clearDraft = (id) =>
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const handleSavePayment = async (s) => {
    setPayError("");
    const d = draftOf(s);
    const who = `${s.shirtName || "?"} (${s.email || "bez e-mailu"})`;

    let target = 0;
    if (d.status === "full") {
      if (!Number.isFinite(price) || price <= 0) {
        setPayError("U Vody není nastavená cena (admin → Info o Vodě).");
        return;
      }
      target = round2(price);
    } else if (d.status === "partial") {
      target = round2(Number(d.amount));
      if (!Number.isFinite(target) || target <= 0) {
        setPayError("U platby části zadej částku větší než 0.");
        return;
      }
    }

    const delta = round2(target - recordedAmount(s, price));
    const text =
      delta > 0
        ? `Přičíst ${formatCzk(delta)} do pokladny?\n\n${who}`
        : delta < 0
        ? `Odečíst ${formatCzk(-delta)} z pokladny (úprava platby)?\n\n${who}`
        : `Změnit stav platby bez pohybu v pokladně?\n\n${who}`;
    if (!confirm(`${text}\n\nZáznam v historii už nepůjde smazat ani upravit.`)) return;

    setSavingId(s.id);
    try {
      await setWaterPayment({
        signupId: s.id,
        status: d.status,
        partialAmount: d.amount,
        price,
        userEmail: user.email,
      });
      clearDraft(s.id);
    } catch (err) {
      console.error(err);
      setPayError(
        err.code === "permission-denied"
          ? "Nemáš oprávnění měnit platby."
          : err.message || "Uložení platby se nepovedlo."
      );
    } finally {
      setSavingId(null);
    }
  };

  const paidFull = signups.filter((s) => paymentStatusOf(s) === "full").length;
  const paidPartial = signups.filter((s) => paymentStatusOf(s) === "partial").length;
  const unpaid = signups.length - paidFull - paidPartial;
  const expectedTotal = Number.isFinite(price) ? round2(price * signups.length) : null;

  if (!authReady) {
    return <div className="comodore-loading">Načítám… 💰</div>;
  }

  if (!user) {
    return (
      <div className="comodore-login">
        <div className="comodore-login-box">
          <h1>💰 Pokladna</h1>
          <form onSubmit={handleLogin}>
            <input
              type="email"
              placeholder="E-mail"
              value={email}
              autoComplete="username"
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Heslo"
              value={password}
              autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {loginError && <p className="comodore-error">{loginError}</p>}
            <button type="submit">Přihlásit se</button>
          </form>
        </div>
      </div>
    );
  }

  if (access === "checking") {
    return <div className="comodore-loading">Ověřuji oprávnění… 💰</div>;
  }

  if (access === "error") {
    return (
      <div className="comodore-login">
        <div className="comodore-login-box">
          <h1>💰 Pokladna</h1>
          <p className="comodore-error">Oprávnění se nepodařilo ověřit. Obnov stránku.</p>
          <button className="comodore-logout-wide" onClick={() => signOut(auth)}>
            Odhlásit se
          </button>
        </div>
      </div>
    );
  }

  if (access === "denied" || forbidden) {
    return (
      <div className="comodore-login">
        <div className="comodore-login-box">
          <h1>💰 Pokladna</h1>
          <p className="comodore-error">Tento účet nemá přístup do pokladny.</p>
          <button className="comodore-logout-wide" onClick={() => signOut(auth)}>
            Odhlásit se
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="comodore">
      <div className="comodore-header">
        <h1>💰 Pokladna</h1>
        <div className="comodore-header-right">
          <span className="comodore-user">{user.email}</span>
          <button className="comodore-logout" onClick={() => signOut(auth)}>
            Odhlásit se
          </button>
        </div>
      </div>

      <div className="comodore-balance">
        <span className="comodore-balance-label">Aktuální stav pokladny</span>
        <span className={`comodore-balance-value${balance < 0 ? " negative" : ""}`}>
          {loadingTx ? "…" : formatCzk(balance)}
        </span>
      </div>

      <div className="comodore-section">
        <h2>Platby na Vodu {year}</h2>
        <p className="comodore-summary">
          Cena: {Number.isFinite(price) ? formatCzk(price) : "není nastavena"} · Zaplaceno celé:{" "}
          {paidFull} · Část: {paidPartial} · Nezaplaceno: {unpaid}
          {expectedTotal !== null && (
            <>
              {" "}
              · Vybráno {formatCzk(collected)} z {formatCzk(expectedTotal)}
            </>
          )}
        </p>
        {payError && <p className="comodore-error comodore-left">{payError}</p>}

        {sortedSignups.length === 0 ? (
          <p>Zatím žádné přihlášky.</p>
        ) : (
          <div className="comodore-table-wrap">
            <table className="comodore-table comodore-signups">
              <thead>
                <tr>
                  <th>Hodnost</th>
                  <th>Jméno na tričku</th>
                  <th>E-mail</th>
                  <th>Velikost</th>
                  <th>Střih</th>
                  <th>Student</th>
                  <th>Délka pobytu</th>
                  <th>Doprava</th>
                  <th>Platba</th>
                </tr>
              </thead>
              <tbody>
                {sortedSignups.map((s) => {
                  const d = draftOf(s);
                  const dirty = isDirty(s);
                  const busy = savingId === s.id;

                  return (
                    <tr key={s.id}>
                      <td>{s.rank || "—"}</td>
                      <td>{s.shirtName}</td>
                      <td>{s.email}</td>
                      <td>{s.shirtSize}</td>
                      <td>{s.shirtCut}</td>
                      <td>{s.student === "ano" ? "Ano" : "Ne"}</td>
                      <td>
                        {s.duration === "celá"
                          ? "Celá doba"
                          : s.durationSpecification || "Specifikuj délku"}
                      </td>
                      <td>{TRANSPORT[s.transport] || s.transport || "—"}</td>
                      <td>
                        <div className="comodore-pay">
                          <select
                            value={d.status}
                            disabled={busy}
                            onChange={(e) => updateDraft(s, { status: e.target.value })}
                          >
                            <option value="none">Nezaplaceno</option>
                            <option value="full">Platil/a celé</option>
                            <option value="partial">Platil/a část</option>
                          </select>
                          {d.status === "partial" && (
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              placeholder="Kč"
                              value={d.amount}
                              disabled={busy}
                              onChange={(e) => updateDraft(s, { amount: e.target.value })}
                            />
                          )}
                          {dirty && (
                            <>
                              <button
                                className="comodore-pay-save"
                                disabled={busy}
                                onClick={() => handleSavePayment(s)}
                              >
                                {busy ? "Ukládám…" : "Uložit"}
                              </button>
                              <button
                                className="comodore-pay-cancel"
                                disabled={busy}
                                onClick={() => clearDraft(s.id)}
                              >
                                Zrušit
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="comodore-section">
        <h2>Odečíst z pokladny</h2>
        <form className="comodore-form" onSubmit={handleSubmit}>
          <label className="comodore-label">
            Částka (Kč)
            <input
              type="number"
              min="0.01"
              step="0.01"
              placeholder="např. 250"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label className="comodore-label">
            Za co se platilo
            <textarea
              placeholder="Např. nákup pitné vody na akci"
              maxLength={200}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              required
            />
          </label>
          {formError && <p className="comodore-error">{formError}</p>}
          <button type="submit" disabled={saving || loadingTx}>
            {saving ? "Ukládám…" : "Odečíst z pokladny"}
          </button>
        </form>
      </div>

      <div className="comodore-section">
        <h2>Historie transakcí</h2>
        {loadingTx ? (
          <p>Načítám…</p>
        ) : rows.length === 0 ? (
          <p>Zatím žádné transakce.</p>
        ) : (
          <div className="comodore-table-wrap">
            <table className="comodore-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Popis</th>
                  <th className="num">Částka</th>
                  <th className="num">Zůstatek</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td>{formatDateTime(t)}</td>
                    <td>{t.comment}</td>
                    <td className={`num ${t.signedAmount < 0 ? "minus" : "plus"}`}>
                      {t.signedAmount > 0 ? "+" : ""}
                      {formatCzk(t.signedAmount ?? 0)}
                    </td>
                    <td className="num">{formatCzk(t.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}