import { db } from "../firebase";
import { getWaterNames } from "../utils/waterNames";
import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, serverTimestamp,
} from "firebase/firestore";

const INFO = () => doc(db, "waterEventInfo", "current");

// Firestore batch zvládne max 500 operací, držíme se pod limitem.
async function commitInChunks(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
}

// Zkopíruje živé přihlášky a stany do waterArchive/{archiveId}/signups|tents.
async function copyLiveToArchive(archiveId) {
  const archiveRef = doc(db, "waterArchive", archiveId);
  const [signups, tents] = await Promise.all([
    getDocs(collection(db, "waterSignups")),
    getDocs(collection(db, "tents")),
  ]);

  await commitInChunks([
    ...signups.docs.map((d) => (b) => b.set(doc(archiveRef, "signups", d.id), d.data())),
    ...tents.docs.map((d) => (b) => b.set(doc(archiveRef, "tents", d.id), d.data())),
  ]);

  await updateDoc(archiveRef, {
    signupCount: signups.size,
    tentCount: tents.size,
    syncedAt: serverTimestamp(),
  });

  return { signups, tents };
}

export const closeRegistration = () =>
  updateDoc(INFO(), { status: "closed", closedAt: serverTimestamp() });

// Otevře přihlašování (po spuštění nového ročníku, nebo znovu po ukončení).
export const openRegistration = () =>
  updateDoc(INFO(), { status: "open", openedAt: serverTimestamp() });

export async function archiveSeason() {
  const info = (await getDoc(INFO())).data();
  if (info?.status !== "closed") throw new Error("Nejdřív ukonči přihlašování.");

  const archiveId = (info.dateFrom || "").slice(0, 4) || String(new Date().getFullYear());
  const archiveRef = doc(db, "waterArchive", archiveId);
  if ((await getDoc(archiveRef)).exists()) {
    throw new Error(`Archiv ${archiveId} už existuje.`);
  }

  await setDoc(archiveRef, { info, title: getWaterNames(info).fullTitle, archivedAt: serverTimestamp() });
  await copyLiveToArchive(archiveId);
  await updateDoc(INFO(), { status: "archived", archiveId, archivedAt: serverTimestamp() });
  return archiveId;
}

// newInfo = { title, dateFrom, dateTo, location, description, price, logoUrl }
export async function startNextSeason(newInfo) {
  const info = (await getDoc(INFO())).data();
  if (info?.status !== "archived" || !info.archiveId) {
    throw new Error("Nejdřív archivuj aktuální ročník.");
  }

  // Finální dosynchronizace archivu (např. změněné "zaplaceno" po archivaci),
  // až potom se živá data smažou.
  const { signups, tents } = await copyLiveToArchive(info.archiveId);
  await commitInChunks([...signups.docs, ...tents.docs].map((d) => (b) => b.delete(d.ref)));

  // Nový ročník je hned vidět veřejně (info), ale přihlašování je zavřené,
  // dokud admin neklikne na "Otevřít přihlašování".
  await setDoc(INFO(), { ...newInfo, status: "closed", startedAt: serverTimestamp() });
}

export async function listArchives() {
  const snap = await getDocs(collection(db, "waterArchive"));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => b.id.localeCompare(a.id));
}

export async function loadArchive(id) {
  const ref = doc(db, "waterArchive", id);
  const [s, t] = await Promise.all([
    getDocs(collection(ref, "signups")),
    getDocs(collection(ref, "tents")),
  ]);
  return {
    signups: s.docs.map((d) => ({ id: d.id, ...d.data() })),
    tents: t.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}

function save(content, type, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// format: "csv" (jen přihlášky, středník + BOM pro český Excel) | "json" (přihlášky i stany)
export async function downloadArchive(id, format = "csv") {
  const { signups, tents } = await loadArchive(id);

  if (format === "json") {
    const json = JSON.stringify(
      { signups, tents },
      function (key, value) {
        const raw = this[key];
        return raw?.toDate ? raw.toDate().toISOString() : value;
      },
      2
    );
    return save(json, "application/json", `voda-${id}.json`);
  }

  const cols = [...new Set(signups.flatMap((r) => Object.keys(r)))];
  const cell = (v) =>
    `"${String(v?.toDate ? v.toDate().toISOString() : v ?? "").replace(/"/g, '""')}"`;
  const csv =
    "\uFEFF" +
    [cols.join(";"), ...signups.map((r) => cols.map((c) => cell(r[c])).join(";"))].join("\n");
  save(csv, "text/csv;charset=utf-8", `voda-${id}.csv`);
}