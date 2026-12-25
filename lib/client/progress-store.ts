"use client";
import { useCallback, useState, useSyncExternalStore } from "react";
import { emptyProgress, merge, type Progress } from "../progress/rules";
import type { Range } from "../progress/ranges";

export type Entry =
  | { type: "lesson"; id: number; position: number; watched: Range[]; done: boolean; at: number }
  | { type: "undo"; id: number; position: number; watched: Range[]; at: number }
  | { type: "book"; id: number; last: number; read: Range[]; at: number }
  | { type: "item"; id: number; done: boolean }
  | { type: "choice"; id: number; options: number[] }
  | { type: "enroll"; id: number };

type Guest = Progress & { enrolled: number[] };
const GUEST = "maarij.guest";
const QUEUE = "maarij.queue";
const LAST = "maarij.last";
const emptyGuest = (): Guest => ({ ...emptyProgress(), enrolled: [] });

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // private window or full storage: progress lives for this visit only
  }
}

export function apply(p: Progress, e: Entry): Progress {
  switch (e.type) {
    case "lesson":
      return merge(p, { ...emptyProgress(), lessons: { [e.id]: { position: e.position, watched: e.watched, done: e.done, at: e.at } } });
    case "undo":
      return { ...p, lessons: { ...p.lessons, [e.id]: { position: e.position, watched: e.watched, done: false, at: e.at } } };
    case "book":
      return merge(p, { ...emptyProgress(), books: { [e.id]: { last: e.last, read: e.read, at: e.at } } });
    case "item": {
      const items = { ...p.items };
      if (e.done) items[e.id] = true;
      else delete items[e.id];
      return { ...p, items };
    }
    case "choice":
      return { ...p, choices: { ...p.choices, [e.id]: e.options } };
    case "enroll":
      return p;
  }
}

/** Adds an entry, dropping the ones it makes useless. Undoing a lesson also cancels its earlier saves. */
export const supersede = (list: Entry[], e: Entry): Entry[] =>
  [...list.filter((x) => x.id !== e.id || (x.type !== e.type && !(e.type === "undo" && x.type === "lesson"))), e];

/* ---------- guest: kept in this browser ---------- */

let guest: Guest | null = null;
const serverGuest = emptyGuest();
const listeners = new Set<() => void>();
const getGuest = () => (guest ??= { ...emptyGuest(), ...read<Partial<Guest>>(GUEST, {}) });

function setGuest(next: Guest) {
  guest = next;
  write(GUEST, next);
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function guestRecord(e: Entry) {
  const g = getGuest();
  const enrolled = e.type === "enroll" && !g.enrolled.includes(e.id) ? [...g.enrolled, e.id] : g.enrolled;
  setGuest({ ...apply(g, e), enrolled });
}

/** Moves a guest's work into the account. Kept in the browser if the server can't be reached. */
export async function mergeGuest(): Promise<boolean> {
  const g = getGuest();
  const entries: Entry[] = [
    ...g.enrolled.map((id) => ({ type: "enroll" as const, id })),
    ...Object.entries(g.lessons).map(([id, l]) => ({ type: "lesson" as const, id: Number(id), ...l })),
    ...Object.entries(g.books).map(([id, b]) => ({ type: "book" as const, id: Number(id), ...b })),
    ...Object.keys(g.items).map((id) => ({ type: "item" as const, id: Number(id), done: true })),
    ...Object.entries(g.choices).map(([id, options]) => ({ type: "choice" as const, id: Number(id), options })),
  ];
  if (!entries.length || !(await post(entries))) return false;
  setGuest(emptyGuest());
  return true;
}

/* ---------- signed in: kept on the server ---------- */

async function post(entries: Entry[]): Promise<boolean> {
  try {
    const r = await fetch("/api/progress", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entries }), keepalive: entries.length < 50,
    });
    // a refused entry would be refused again: only network and server trouble is worth retrying
    return r.ok || r.status === 400;
  } catch {
    return false;
  }
}

export async function flushQueue() {
  const q = read<Entry[]>(QUEUE, []);
  if (!q.length || !(await post(q))) return;
  const sent = new Set(q.map((x) => JSON.stringify(x)));
  write(QUEUE, read<Entry[]>(QUEUE, []).filter((x) => !sent.has(JSON.stringify(x))));
}

/** One at a time, so that marking and unmarking quickly arrive in the order they were pressed. */
let sending: Promise<void> = Promise.resolve();
const send = (e: Entry) => (sending = sending.then(() => deliver(e)));

async function deliver(e: Entry) {
  // older saves still waiting must reach the server first, or they would override this one
  const waiting = read<Entry[]>(QUEUE, []).length > 0;
  if (!waiting && (await post([e]))) return;
  write(QUEUE, supersede(read<Entry[]>(QUEUE, []), e));
  if (waiting) await flushQueue();
}

/** This visit's saves: a page restored by "back" still carries the progress it was first loaded with. */
let recent: Entry[] = [];
export const forgetRecent = () => void (recent = []);

/** Last save while the page is closing. */
export function beacon(signedIn: boolean, e: Entry) {
  if (!signedIn) return guestRecord(e);
  recent = supersede(recent, e);
  const body = new Blob([JSON.stringify({ entries: [e] })], { type: "application/json" });
  if (!navigator.sendBeacon?.("/api/progress", body)) void send(e);
}

/** The same interface for guests and signed-in learners. */
export function useProgress(signedIn: boolean, initial: Progress) {
  const local = useSyncExternalStore(subscribe, getGuest, () => serverGuest);
  const [mine, setMine] = useState(() => recent.reduce(apply, initial));
  const record = useCallback((e: Entry) => {
    if (signedIn) {
      recent = supersede(recent, e);
      setMine((p) => apply(p, e));
      void send(e);
    } else guestRecord(e);
  }, [signedIn]);
  return { progress: signedIn ? mine : local, enrolled: local.enrolled, record };
}

/* ---------- "continue where you stopped" for guests ---------- */

export type Last = { href: string; title: string; sub: string };
export const setLast = (l: Last) => write(LAST, l);
let lastCache: { raw: string | null; v: Last | null } = { raw: null, v: null };
export function useLast(): Last | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(LAST);
      } catch {
        // no storage, nothing to resume
      }
      if (raw !== lastCache.raw) lastCache = { raw, v: raw ? (JSON.parse(raw) as Last) : null };
      return lastCache.v;
    },
    () => null,
  );
}
