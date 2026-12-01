import { useState, useEffect, Fragment } from "react";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "firebase/auth";
import { collection, getDocs, addDoc, deleteDoc, doc, updateDoc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "../firebase";
import { isPast, isUpcoming, byDate, formatDate } from "../utils/eventDates";
import useTreasury from "../hooks/useTreasury";
import { formatCzk, paymentLabel } from "../utils/money";
import { normalizeHashtag, withNames } from "../utils/waterNames";
import {
  closeRegistration,
  openRegistration,
  archiveSeason,
  startNextSeason,
  listArchives,
  loadArchive,
  downloadArchive,
} from "../services/waterSeason";
import "./Admin.css";

export default function Admin() {
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  // checking | granted | denied | error  (zjišťuje se podle pravidel databáze)
  const [access, setAccess] = useState("checking");

  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [pastEvents, setPastEvents] = useState([]);
  const [waterSignups, setWaterSignups] = useState([]);

  const [activeTab, setActiveTab] = useState("events");

  const [editingPast, setEditingPast] = useState(null);

  const [newEvent, setNewEvent] = useState({
    title: "", date: "", time: "", location: "", description: "", price: "", active: true
  });

  const [editingEvent, setEditingEvent] = useState(null);
  const [expandedEvents, setExpandedEvents] = useState({});

  const [newPast, setNewPast] = useState({
    year: "", title: "", description: "", youtubeUrl: "", photoUrl: ""
  });
  const [uploadingPastPhoto, setUploadingPastPhoto] = useState(false);

  const [waterInfo, setWaterInfo] = useState({
    hashtag: "", edition: "", title: "", dateFrom: "", dateTo: "", location: "", description: "", price: "", logoUrl: ""
  });

  const [uploadingLogo, setUploadingLogo] = useState(false);

  // --- ročníky Vody: stav, archiv, nový ročník ---
  const [archives, setArchives] = useState([]);
  const [openedArchive, setOpenedArchive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nextInfo, setNextInfo] = useState({
    hashtag: "", edition: "", title: "", dateFrom: "", dateTo: "", location: "", description: "", price: "", logoUrl: ""
  });

  const waterStatus = waterInfo.status ?? "open"; // open | closed | archived
  const waterYear = (waterInfo.dateFrom || "").slice(0, 4);
  const allowedUser = access === "granted" ? user : null;
  const { balance: cashBalance, loading: cashLoading, forbidden: cashForbidden } = useTreasury(allowedUser);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return () => unsub();
  }, []);

  // Admin smí číst dokument adminAccess/check, ostatní účty (i pokladník) ne.
  // Rozhoduje tedy databáze, ne seznam e-mailů v kódu.
  useEffect(() => {
    if (!user) {
      setAccess("checking");
      return undefined;
    }
    let cancelled = false;
    setAccess("checking");
    getDoc(doc(db, "adminAccess", "check"))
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

  const fetchEvents = async () => {
    const snapshot = await getDocs(collection(db, "events"));
    setEvents(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
  };

  const fetchRegistrations = async () => {
    const snapshot = await getDocs(collection(db, "registrations"));
    setRegistrations(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
  };

  const fetchPastEvents = async () => {
    const snapshot = await getDocs(collection(db, "pastEvents"));
    const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    data.sort((a, b) => b.year - a.year);
    setPastEvents(data);
  };

  const fetchWaterSignups = async () => {
    const snapshot = await getDocs(collection(db, "waterSignups"));
    setWaterSignups(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
  };

  const fetchWaterInfo = async () => {
    const snapshot = await getDoc(doc(db, "waterEventInfo", "current"));
    if (snapshot.exists()) setWaterInfo(withNames(snapshot.data()));
  };

  const fetchArchives = async () => {
    setArchives(await listArchives());
  };

  // Registrace patří k akci podle eventId (pokud ho má), jinak podle názvu akce.
  const belongsTo = (reg, ev) =>
    reg.eventId ? reg.eventId === ev.id : reg.eventTitle === ev.title;

  const handleSaveWaterInfo = async (e) => {
    e.preventDefault();
    const edition = Number(waterInfo.edition);
    if (!Number.isInteger(edition) || edition < 1) {
      alert("Ročník musí být celé číslo od 1.");
      return;
    }
    await setDoc(
      doc(db, "waterEventInfo", "current"),
      {
        ...waterInfo,
        hashtag: normalizeHashtag(waterInfo.hashtag),
        title: waterInfo.title.trim(),
        edition,
        price: Number(waterInfo.price),
      },
      { merge: true } // nikdy nesmaže status / archiveId
    );
    alert("Uloženo!");
  };

  const handleDeleteWaterSignup = async (id) => {
    if (confirm("Opravdu smazat tuto přihlášku na Vodu?")) {
      await deleteDoc(doc(db, "waterSignups", id));
      fetchWaterSignups();
    }
  };

  const handleLogoUpload = async (e, setInfo = setWaterInfo) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingLogo(true);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET);

    try {
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${import.meta.env.VITE_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: "POST", body: formData }
      );
      const data = await res.json();
      if (!res.ok || !data.secure_url) {
        console.error("Cloudinary error:", data);
        alert("Nahrání loga se nepodařilo: " + (data.error?.message || "neznámá chyba"));
        return;
      }
      setInfo(prev => ({ ...prev, logoUrl: data.secure_url }));
    } catch (err) {
      console.error("Upload selhal:", err);
      alert("Nahrání loga se nepodařilo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleEditEvent = (event) => {
    setNewEvent({
      title: event.title,
      date: event.date,
      time: event.time || "",
      location: event.location,
      description: event.description,
      price: event.price,
      active: event.active,
    });
    setEditingEvent(event.id);
    setActiveTab("addEvent");
  };

  const handleCancelEditEvent = () => {
    setEditingEvent(null);
    setNewEvent({ title: "", date: "", time: "", location: "", description: "", price: "", active: true });
  };

  const updateRank = async (id, rank) => {
    setWaterSignups(prev =>
      prev.map(s => (s.id === id ? { ...s, rank } : s))
    );
    await updateDoc(doc(db, "waterSignups", id), { rank });
  };

  const handlePastPhotoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingPastPhoto(true);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("upload_preset", import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET);

    try {
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${import.meta.env.VITE_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: "POST", body: formData }
      );
      const data = await res.json();

      if (!res.ok || !data.secure_url) {
        console.error("Cloudinary error:", data);
        alert("Nahrání fotky se nepodařilo: " + (data.error?.message || "neznámá chyba"));
        return;
      }

      setNewPast(prev => ({ ...prev, photoUrl: data.secure_url }));
    } catch (err) {
      console.error("Upload selhal:", err);
      alert("Nahrání fotky se nepodařilo.");
    } finally {
      setUploadingPastPhoto(false);
    }
  };

  useEffect(() => {
    if (allowedUser) {
      fetchEvents();
      fetchRegistrations();
      fetchPastEvents();
      fetchWaterSignups();
      fetchWaterInfo();
      fetchArchives();
    }
  }, [allowedUser]);

  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(auth, email, password);
      setError("");
    } catch {
      setError("Špatný e-mail nebo heslo.");
    }
  };

  const handleAddEvent = async (e) => {
    e.preventDefault();
    if (editingEvent) {
      await updateDoc(doc(db, "events", editingEvent), {
        ...newEvent,
        price: Number(newEvent.price),
      });
      setEditingEvent(null);
    } else {
      await addDoc(collection(db, "events"), {
        ...newEvent,
        price: Number(newEvent.price),
        active: true,
      });
    }
    setNewEvent({ title: "", date: "", time: "", location: "", description: "", price: "", active: true });
    fetchEvents();
    setActiveTab("events");
  };

  const handleDeleteEvent = async (event) => {
    const regs = registrations.filter(r => belongsTo(r, event));
    const text = regs.length > 0
      ? `Opravdu smazat akci "${event.title}" včetně ${regs.length} přihlášek?`
      : `Opravdu smazat akci "${event.title}"?`;
    if (confirm(text)) {
      await Promise.all(regs.map(r => deleteDoc(doc(db, "registrations", r.id))));
      await deleteDoc(doc(db, "events", event.id));
      fetchEvents();
      fetchRegistrations();
    }
  };

  const handleSubmitPast = async (e) => {
    e.preventDefault();
    if (editingPast) {
      await updateDoc(doc(db, "pastEvents", editingPast), {
        ...newPast,
        year: Number(newPast.year),
      });
      setEditingPast(null);
    } else {
      await addDoc(collection(db, "pastEvents"), {
        ...newPast,
        year: Number(newPast.year),
      });
    }
    setNewPast({ year: "", title: "", description: "", youtubeUrl: "", photoUrl: "" });
    fetchPastEvents();
    setActiveTab("past");
  };

  const handleEditPast = (p) => {
    setNewPast({
      year: p.year,
      title: p.title,
      description: p.description,
      youtubeUrl: p.youtubeUrl || "",
      photoUrl: p.photoUrl || "",
    });
    setEditingPast(p.id);
    setActiveTab("addPast");
  };

  const handleCancelEditPast = () => {
    setEditingPast(null);
    setNewPast({ year: "", title: "", description: "", youtubeUrl: "", photoUrl: "" });
  };

  const handleDeletePast = async (id) => {
    if (confirm("Opravdu smazat tento záznam?")) {
      await deleteDoc(doc(db, "pastEvents", id));
      fetchPastEvents();
    }
  };

  // --- ročníky Vody ---
  const runSeasonAction = async (fn, confirmText) => {
    if (!confirm(confirmText)) return;
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      console.error(err);
      alert(err.message || "Něco se nepovedlo.");
    } finally {
      setBusy(false);
      await Promise.all([fetchWaterInfo(), fetchWaterSignups(), fetchArchives()]);
    }
  };

  const handleCloseRegistration = () =>
    runSeasonAction(
      closeRegistration,
      "Ukončit přihlašování na Vodu? Přihlašovací formulář i stany se zavřou."
    );

  const handleOpenRegistration = () =>
    runSeasonAction(
      openRegistration,
      "Otevřít přihlašování na Vodu? Lidé se budou moct přihlašovat a vytvářet stany."
    );

  const handleArchiveSeason = () =>
    runSeasonAction(
      archiveSeason,
      "Archivovat ročník? Přihlášky a stany se zkopírují do archivu (veřejně nebude nic vidět)."
    );

  const prepareNextSeason = () => {
    setNextInfo({
      hashtag: "",
      edition: Number(waterInfo.edition) > 0 ? Number(waterInfo.edition) + 1 : "",
      title: "",
      dateFrom: "",
      dateTo: "",
      location: waterInfo.location || "",
      description: waterInfo.description || "",
      price: waterInfo.price || "",
      logoUrl: waterInfo.logoUrl || "",
    });
    setActiveTab("nextSeason");
  };

  const handleStartNextSeason = (e) => {
    e.preventDefault();
    const edition = Number(nextInfo.edition);
    if (!Number.isInteger(edition) || edition < 1) {
      alert("Ročník musí být celé číslo od 1.");
      return;
    }
    runSeasonAction(
      async () => {
        await startNextSeason({
          ...nextInfo,
          hashtag: normalizeHashtag(nextInfo.hashtag),
          title: nextInfo.title.trim(),
          edition,
          price: Number(nextInfo.price),
        });
        setActiveTab("water");
      },
      "Spustit nový ročník? Živé přihlášky a stany se smažou (zůstanou v archivu). Nový ročník se zobrazí veřejně, ale přihlašování zůstane uzavřené, dokud ho neotevřeš."
    );
  };

  const handleOpenArchive = async (id) => {
    setOpenedArchive({ id, ...(await loadArchive(id)) });
  };

  // Akce rozdělené na nadcházející a uplynulé (nic se nemaže, na veřejném webu
  // se prošlé akce jen skrývají).
  const upcomingEvents = events.filter(isUpcoming).sort(byDate);
  const finishedEvents = events.filter(isPast).sort((a, b) => byDate(b, a));

  // Přihlášky k akcím, které už neexistují.
  const orphanRegs = registrations.filter(
    r => !events.some(ev => belongsTo(r, ev))
  );

  const toggleEvent = (id) =>
    setExpandedEvents(prev => ({ ...prev, [id]: !prev[id] }));

  const renderEventTable = (list, emptyText) => {
    if (list.length === 0) return <p>{emptyText}</p>;

    return (
      <table className="admin-table">
        <thead>
          <tr>
            <th></th>
            <th>Název</th>
            <th>Datum</th>
            <th>Čas</th>
            <th>Místo</th>
            <th>Cena</th>
            <th>Aktivní</th>
            <th>Přihlášení</th>
            <th>Akce</th>
          </tr>
        </thead>
        <tbody>
          {list.map(event => {
            const regs = registrations.filter(r => belongsTo(r, event));
            const isOpen = !!expandedEvents[event.id];

            return (
              <Fragment key={event.id}>
                <tr
                  className={`admin-event-row${isOpen ? " open" : ""}`}
                  onClick={() => toggleEvent(event.id)}
                >
                  <td className="admin-event-chevron">{isOpen ? "▾" : "▸"}</td>
                  <td>{event.title}</td>
                  <td>{formatDate(event.date)}</td>
                  <td>{event.time || "—"}</td>
                  <td>{event.location}</td>
                  <td>{event.price} Kč</td>
                  <td>{event.active ? "✅" : "❌"}</td>
                  <td>{regs.length}</td>
                  <td>
                    <button
                      className="btn-edit"
                      onClick={e => { e.stopPropagation(); handleEditEvent(event); }}
                    >
                      Upravit
                    </button>
                    <button
                      className="btn-delete"
                      onClick={e => { e.stopPropagation(); handleDeleteEvent(event); }}
                    >
                      Smazat
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr className="admin-event-regs-row">
                    <td colSpan={9}>
                      {regs.length === 0 ? (
                        <p className="admin-event-empty">Zatím nikdo.</p>
                      ) : (
                        <table className="admin-table">
                          <thead>
                            <tr>
                              <th>Jméno</th>
                              <th>E-mail</th>
                              <th>Zaplaceno</th>
                              <th>Datum přihlášení</th>
                            </tr>
                          </thead>
                          <tbody>
                            {regs.map(reg => (
                              <tr key={reg.id}>
                                <td>{reg.name}</td>
                                <td>{reg.email}</td>
                                <td>{reg.paid ? "✅" : "❌"}</td>
                                <td>{reg.createdAt?.toDate?.()?.toLocaleDateString("cs-CZ") ?? "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    );
  };

  if (!user) {
    return (
      <div className="admin-login">
        <div className="admin-login-box">
          <h1>🏴‍☠️ Admin</h1>
          <form onSubmit={handleLogin}>
            <input type="email" placeholder="E-mail" value={email} autoComplete="username"
              onChange={e => setEmail(e.target.value)} required />
            <input type="password" placeholder="Heslo" value={password} autoComplete="current-password"
              onChange={e => setPassword(e.target.value)} required />
            {error && <p className="admin-error">{error}</p>}
            <button type="submit">Přihlásit se</button>
          </form>
        </div>
      </div>
    );
  }

  if (access === "checking") {
    return (
      <div className="admin-login">
        <div className="admin-login-box">
          <h1>🏴‍☠️ Admin</h1>
          <p className="admin-login-note">Ověřuji oprávnění…</p>
        </div>
      </div>
    );
  }

  if (access === "error") {
    return (
      <div className="admin-login">
        <div className="admin-login-box">
          <h1>🏴‍☠️ Admin</h1>
          <p className="admin-error">Oprávnění se nepodařilo ověřit. Obnov stránku.</p>
          <button className="admin-logout-wide" onClick={() => signOut(auth)}>Odhlásit se</button>
        </div>
      </div>
    );
  }

  if (access === "denied") {
    return (
      <div className="admin-login">
        <div className="admin-login-box">
          <h1>🏴‍☠️ Admin</h1>
          <p className="admin-error">Tento účet nemá přístup do admin panelu.</p>
          <button className="admin-logout-wide" onClick={() => signOut(auth)}>Odhlásit se</button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin">
      <div className="admin-header">
        <h1>🏴‍☠️ Admin panel</h1>
        <div className="admin-header-right">
          <span className="admin-user">{user.email}</span>
          <button className="admin-logout" onClick={() => signOut(auth)}>Odhlásit se</button>
        </div>
      </div>

      <div className="admin-cash">
        <span className="admin-cash-label">💰 Stav pokladny</span>
        <span className="admin-cash-value">
          {cashForbidden ? "—" : cashLoading ? "…" : formatCzk(cashBalance)}
        </span>
      </div>

      <div className="admin-tabs">
        <button className={activeTab === "events" ? "active" : ""} onClick={() => setActiveTab("events")}>Akce</button>
        <button className={activeTab === "addEvent" ? "active" : ""} onClick={() => setActiveTab("addEvent")}>+ Přidat akci</button>
        <button className={activeTab === "past" ? "active" : ""} onClick={() => setActiveTab("past")}>Minulé vody</button>
        <button className={activeTab === "addPast" ? "active" : ""} onClick={() => setActiveTab("addPast")}>+ Přidat minulou vodu</button>
        <button className={activeTab === "water" ? "active" : ""} onClick={() => setActiveTab("water")}>Přihlášení na Vodu {waterYear}</button>
        <button className={activeTab === "waterInfo" ? "active" : ""} onClick={() => setActiveTab("waterInfo")}>Info o Vodě</button>
        <button className={activeTab === "archive" ? "active" : ""} onClick={() => setActiveTab("archive")}>Archiv</button>
      </div>

      {activeTab === "events" && (
        <div className="admin-section">
          <h2>Akce</h2>
          {renderEventTable(upcomingEvents, "Žádné nadcházející akce.")}

          <h2 className="admin-subheading">Uplynulé akce</h2>
          {renderEventTable(finishedEvents, "Žádné uplynulé akce.")}

          {orphanRegs.length > 0 && (
            <>
              <h2 className="admin-subheading">Přihlášky ke smazaným akcím</h2>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Jméno</th>
                    <th>E-mail</th>
                    <th>Akce</th>
                    <th>Zaplaceno</th>
                    <th>Datum přihlášení</th>
                  </tr>
                </thead>
                <tbody>
                  {orphanRegs.map(reg => (
                    <tr key={reg.id}>
                      <td>{reg.name}</td>
                      <td>{reg.email}</td>
                      <td>{reg.eventTitle}</td>
                      <td>{reg.paid ? "✅" : "❌"}</td>
                      <td>{reg.createdAt?.toDate?.()?.toLocaleDateString("cs-CZ") ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}

      {activeTab === "addEvent" && (
        <div className="admin-section">
          <h2>{editingEvent ? "Upravit akci" : "Přidat novou akci"}</h2>
          <form className="admin-form" onSubmit={handleAddEvent}>
            <input placeholder="Název akce" value={newEvent.title}
              onChange={e => setNewEvent({ ...newEvent, title: e.target.value })} required />
            <div className="admin-date-range">
              <label className="admin-form-label">
                Datum
                <input type="date" value={newEvent.date}
                  onChange={e => setNewEvent({ ...newEvent, date: e.target.value })} required />
              </label>
              <label className="admin-form-label">
                Čas
                <input type="time" value={newEvent.time}
                  onChange={e => setNewEvent({ ...newEvent, time: e.target.value })} />
              </label>
            </div>
            <input placeholder="Místo" value={newEvent.location}
              onChange={e => setNewEvent({ ...newEvent, location: e.target.value })} required />
            <textarea placeholder="Popis" value={newEvent.description}
              onChange={e => setNewEvent({ ...newEvent, description: e.target.value })} required />
            <input type="number" placeholder="Cena (Kč)" value={newEvent.price}
              onChange={e => setNewEvent({ ...newEvent, price: e.target.value })} required />
            <div className="admin-form-buttons">
              <button type="submit">{editingEvent ? "Uložit změny ✏️" : "Přidat akci 🛶"}</button>
              {editingEvent && (
                <button type="button" className="btn-cancel" onClick={handleCancelEditEvent}>
                  Zrušit úpravu
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {activeTab === "past" && (
        <div className="admin-section">
          <h2>Minulé vody</h2>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Rok</th>
                <th>Název</th>
                <th>Popis</th>
                <th>YouTube</th>
                <th>Akce</th>
              </tr>
            </thead>
            <tbody>
              {pastEvents.map(p => (
                <tr key={p.id}>
                  <td>{p.year}</td>
                  <td>{p.title}</td>
                  <td>{p.description}</td>
                  <td><a href={p.youtubeUrl} target="_blank" rel="noreferrer">Video</a></td>
                  <td>
                    <button className="btn-edit" onClick={() => handleEditPast(p)}>Upravit</button>
                    <button className="btn-delete" onClick={() => handleDeletePast(p.id)}>Smazat</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "addPast" && (
        <div className="admin-section">
          <h2>{editingPast ? "Upravit vodu" : "Přidat minulou vodu"}</h2>
          <form className="admin-form" onSubmit={handleSubmitPast}>
            <label className="admin-form-label">
              Rok
            </label>
            <input placeholder="Rok (např. 2024)" type="number" value={newPast.year}
              onChange={e => setNewPast({ ...newPast, year: e.target.value })} required />
            <label className="admin-form-label">
              Název
            </label>
            <input placeholder="Název (např. #Symfonie – Voda 2024)" value={newPast.title}
              onChange={e => setNewPast({ ...newPast, title: e.target.value })} required />
            <label className="admin-form-label">
              Popis
            </label>
            <textarea placeholder="Popis" value={newPast.description}
              onChange={e => setNewPast({ ...newPast, description: e.target.value })} required />
            <label className="admin-form-label">
              YouTube URL (pokud existuje)
            </label>
            <input placeholder="YouTube URL (nepovinné)" value={newPast.youtubeUrl}
              onChange={e => setNewPast({ ...newPast, youtubeUrl: e.target.value })} />

            <label className="admin-form-label">
              Nebo nahraj fotku (pokud video neexistuje)
              <input type="file" accept="image/*" onChange={handlePastPhotoUpload} />
            </label>
            {uploadingPastPhoto && <p>Nahrávám fotku...</p>}
            {newPast.photoUrl && (
              <img src={newPast.photoUrl} alt="Náhled" className="admin-logo-preview" />
            )}

            <div className="admin-form-buttons">
              <button type="submit">{editingPast ? "Uložit změny ✏️" : "Přidat 🎬"}</button>
              {editingPast && (
                <button type="button" className="btn-cancel" onClick={handleCancelEditPast}>
                  Zrušit úpravu
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {activeTab === "water" && (
        <div className="admin-section">
          <h2>Přihlášení na Vodu {waterYear} ({waterSignups.length})</h2>

          <div className="admin-season-box">
            <span className="admin-season-status">
              {{
                open: "🟢 Přihlašování otevřeno",
                closed: "🟡 Přihlašování uzavřeno",
                archived: "📦 Ročník archivován",
              }[waterStatus]}
            </span>
            {waterStatus === "open" && (
              <button className="btn-delete" disabled={busy} onClick={handleCloseRegistration}>
                Ukončit přihlašování
              </button>
            )}
            {waterStatus === "closed" && (
              <>
                <button className="btn-primary" disabled={busy} onClick={handleOpenRegistration}>
                  Otevřít přihlašování
                </button>
                <button
                  className="btn-edit"
                  disabled={busy || waterSignups.length === 0}
                  title={waterSignups.length === 0 ? "Není co archivovat" : ""}
                  onClick={handleArchiveSeason}
                >
                  Archivovat ročník
                </button>
              </>
            )}
            {waterStatus === "archived" && (
              <button className="btn-primary" disabled={busy} onClick={prepareNextSeason}>
                🚀 Spustit další ročník
              </button>
            )}
          </div>

          <table className="admin-table">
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
                <th>Akce</th>
              </tr>
            </thead>
            <tbody>
              {waterSignups.map(s => (
                <tr key={s.id}>
                  <td>
                    <select
                      className="admin-rank-select"
                      value={s.rank || ""}
                      onChange={e => updateRank(s.id, e.target.value)}
                    >
                      <option value="">—</option>
                      <option value="Plavčík">Plavčík</option>
                      <option value="Plavčice">Plavčice</option>
                      <option value="Kadet">Kadet</option>
                      <option value="Kadetka">Kadetka</option>
                      <option value="Důstojník">Důstojník</option>
                      <option value="Důstojnice">Důstojnice</option>
                      <option value="Kapitán">Kapitán</option>
                      <option value="Kapitánka">Kapitánka</option>
                      <option value="Komodor">Komodor</option>
                      <option value="Komodorka">Komodorka</option>
                      <option value="Admirál">Admirál</option>
                      <option value="Admirálka">Admirálka</option>
                    </select>
                  </td>
                  <td>{s.shirtName}</td>
                  <td>{s.email}</td>
                  <td>{s.shirtSize}</td>
                  <td>{s.shirtCut}</td>
                  <td>{s.student === "ano" ? "Ano" : "Ne"}</td>
                  <td>
                    {s.duration === "celá"
                      ? "Celá doba"
                      : `${s.durationSpecification || "Specifikuj délku"}`}
                  </td>
                  <td>
                    {{
                      "vlak": "Vlak tam i zpět",
                      "vlakTam": "Vlak jen tam",
                      "vlakZpet": "Vlak jen zpět",
                      "vlastní": "Vlastní doprava",
                    }[s.transport] || s.transport || "—"}
                  </td>
                  <td>{paymentLabel(s)}</td>
                  <td>
                    <button className="btn-delete" onClick={() => handleDeleteWaterSignup(s.id)}>Smazat</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(() => {
            const tam = waterSignups.filter(s =>
              s.transport === "vlak" || s.transport === "vlakTam"
            );
            const zpet = waterSignups.filter(s =>
              s.transport === "vlak" || s.transport === "vlakZpet"
            );
            const tamStudenti = tam.filter(s => s.student === "ano").length;
            const tamOstatni = tam.filter(s => s.student !== "ano").length;
            const zpetStudenti = zpet.filter(s => s.student === "ano").length;
            const zpetOstatni = zpet.filter(s => s.student !== "ano").length;

            return (
              <div className="admin-transport-summary">
                <h3>Souhrn dopravy vlakem</h3>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Směr</th>
                      <th>Bez studentské slevy</th>
                      <th>Se studentskou slevou</th>
                      <th>Celkem</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>🚂 Tam</td>
                      <td>{tamOstatni}</td>
                      <td>{tamStudenti}</td>
                      <td>{tamOstatni + tamStudenti}</td>
                    </tr>
                    <tr>
                      <td>🚂 Zpět</td>
                      <td>{zpetOstatni}</td>
                      <td>{zpetStudenti}</td>
                      <td>{zpetOstatni + zpetStudenti}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {activeTab === "waterInfo" && (
        <div className="admin-section">
          <h2>Upravit informace o Vodě</h2>
          <form className="admin-form" onSubmit={handleSaveWaterInfo}>
            <div className="admin-date-range">
              <label className="admin-form-label">
                Hashtag
                <input placeholder="#Dekadence" value={waterInfo.hashtag || ""}
                  onChange={e => setWaterInfo({ ...waterInfo, hashtag: e.target.value })} required />
              </label>
              <label className="admin-form-label">
                Ročník
                <input type="number" min="1" step="1" placeholder="10" value={waterInfo.edition ?? ""}
                  onChange={e => setWaterInfo({ ...waterInfo, edition: e.target.value })} required />
              </label>
            </div>
            <label className="admin-form-label">
              Název
              <input placeholder="Voda 2026" value={waterInfo.title}
                onChange={e => setWaterInfo({ ...waterInfo, title: e.target.value })} required />
            </label>
            <div className="admin-date-range">
              <label className="admin-form-label">
                Od
                <input type="date" value={waterInfo.dateFrom}
                  onChange={e => setWaterInfo({ ...waterInfo, dateFrom: e.target.value })} required />
              </label>
              <label className="admin-form-label">
                Do
                <input type="date" value={waterInfo.dateTo}
                  onChange={e => setWaterInfo({ ...waterInfo, dateTo: e.target.value })} required />
              </label>
            </div>
            <label className="admin-form-label">
              Místo
              <input placeholder="Místo" value={waterInfo.location}
                onChange={e => setWaterInfo({ ...waterInfo, location: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Popis
              <textarea placeholder="Popis" value={waterInfo.description}
                onChange={e => setWaterInfo({ ...waterInfo, description: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Cena (Kč)
              <input type="number" placeholder="Cena (Kč)" value={waterInfo.price}
                onChange={e => setWaterInfo({ ...waterInfo, price: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Logo
              <input type="file" accept="image/*" onChange={handleLogoUpload} />
            </label>
            {uploadingLogo && <p>Nahrávám logo...</p>}
            {waterInfo.logoUrl && (
              <img src={waterInfo.logoUrl} alt="Náhled loga" className="admin-logo-preview" />
            )}
            <button type="submit">Uložit 🛶</button>
          </form>
        </div>
      )}

      {activeTab === "archive" && (
        <div className="admin-section">
          <h2>Archiv ročníků</h2>
          {archives.length === 0 ? (
            <p>Zatím nic archivováno.</p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Rok</th>
                  <th>Název</th>
                  <th>Přihlášky</th>
                  <th>Stany</th>
                  <th>Archivováno</th>
                  <th>Akce</th>
                </tr>
              </thead>
              <tbody>
                {archives.map(a => (
                  <tr key={a.id}>
                    <td>{a.id}</td>
                    <td>{a.title}</td>
                    <td>{a.signupCount ?? "—"}</td>
                    <td>{a.tentCount ?? "—"}</td>
                    <td>{a.archivedAt?.toDate?.()?.toLocaleDateString("cs-CZ") ?? "—"}</td>
                    <td>
                      <button className="btn-edit" onClick={() => handleOpenArchive(a.id)}>Zobrazit</button>
                      <button className="btn-edit" onClick={() => downloadArchive(a.id, "csv")}>CSV</button>
                      <button className="btn-edit" onClick={() => downloadArchive(a.id, "json")}>JSON</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {openedArchive && (
            <div className="admin-transport-summary">
              <h3>Ročník {openedArchive.id} ({openedArchive.signups.length} přihlášek)</h3>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Hodnost</th>
                    <th>Jméno na tričku</th>
                    <th>E-mail</th>
                    <th>Velikost</th>
                    <th>Doprava</th>
                    <th>Zaplaceno</th>
                  </tr>
                </thead>
                <tbody>
                  {openedArchive.signups.map(s => (
                    <tr key={s.id}>
                      <td>{s.rank || "—"}</td>
                      <td>{s.shirtName}</td>
                      <td>{s.email}</td>
                      <td>{s.shirtSize}</td>
                      <td>{s.transport}</td>
                      <td>{paymentLabel(s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3>Stany</h3>
              {openedArchive.tents.length === 0 ? (
                <p>Žádné stany.</p>
              ) : (
                <ul>
                  {openedArchive.tents.map(t => (
                    <li key={t.id}>
                      {t.name} ({(t.people || []).length}/{t.capacity}):{" "}
                      {(t.people || []).map(p => p.name).join(", ") || "nikdo"}
                    </li>
                  ))}
                </ul>
              )}

              <button className="btn-edit" onClick={() => setOpenedArchive(null)}>Zavřít náhled</button>
            </div>
          )}
        </div>
      )}

      {activeTab === "nextSeason" && (
        <div className="admin-section">
          <h2>Spustit další ročník</h2>
          <form className="admin-form" onSubmit={handleStartNextSeason}>
            <div className="admin-date-range">
              <label className="admin-form-label">
                Hashtag
                <input placeholder="#Dekadence" value={nextInfo.hashtag}
                  onChange={e => setNextInfo({ ...nextInfo, hashtag: e.target.value })} required />
              </label>
              <label className="admin-form-label">
                Ročník
                <input type="number" min="1" step="1" placeholder="11" value={nextInfo.edition}
                  onChange={e => setNextInfo({ ...nextInfo, edition: e.target.value })} required />
              </label>
            </div>
            <label className="admin-form-label">
              Název
              <input placeholder="Voda 2027" value={nextInfo.title}
                onChange={e => setNextInfo({ ...nextInfo, title: e.target.value })} required />
            </label>
            <div className="admin-date-range">
              <label className="admin-form-label">
                Od
                <input type="date" value={nextInfo.dateFrom}
                  onChange={e => setNextInfo({ ...nextInfo, dateFrom: e.target.value })} required />
              </label>
              <label className="admin-form-label">
                Do
                <input type="date" value={nextInfo.dateTo}
                  onChange={e => setNextInfo({ ...nextInfo, dateTo: e.target.value })} required />
              </label>
            </div>
            <label className="admin-form-label">
              Místo
              <input placeholder="Místo" value={nextInfo.location}
                onChange={e => setNextInfo({ ...nextInfo, location: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Popis
              <textarea placeholder="Popis" value={nextInfo.description}
                onChange={e => setNextInfo({ ...nextInfo, description: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Cena (Kč)
              <input type="number" placeholder="Cena (Kč)" value={nextInfo.price}
                onChange={e => setNextInfo({ ...nextInfo, price: e.target.value })} required />
            </label>
            <label className="admin-form-label">
              Logo
              <input type="file" accept="image/*" onChange={e => handleLogoUpload(e, setNextInfo)} />
            </label>
            {uploadingLogo && <p>Nahrávám logo...</p>}
            {nextInfo.logoUrl && (
              <img src={nextInfo.logoUrl} alt="Náhled loga" className="admin-logo-preview" />
            )}
            <div className="admin-form-buttons">
              <button type="submit" disabled={busy}>🚀 Spustit ročník</button>
              <button type="button" className="btn-cancel" onClick={() => setActiveTab("water")}>
                Zrušit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}