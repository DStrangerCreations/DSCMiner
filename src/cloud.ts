// Cloud saves: sign in with Google and your save is kept in Firestore (saves/{your uid}).
// Firebase only loads when you have signed in before or press "Sign in". Firestore keeps a local
// cache: a save made offline is stored on the device and uploaded once you are back online.
import type { SaveData } from "./game";

const CONFIG = {
  apiKey: "AIzaSyCi07ya-DjGqGcSBgEY9Es3bPJMBYQ2Mrw",
  authDomain: "dscminer.firebaseapp.com",
  projectId: "dscminer",
  storageBucket: "dscminer.firebasestorage.app",
  messagingSenderId: "87739849514",
  appId: "1:87739849514:web:137d3da68a8598932bdc53",
};
const SIGNED_IN = "dscminer.cloud.v1"; // remembers that this device used cloud saves
/** Purchases can come quickly one after another: upload at most once a minute (ms). */
const THROTTLE = 60000;
/** Even a manual save goes up at most this often (ms); mashing Save game costs no extra writes. */
const MANUAL_GAP = 10000;
/** A save without its timestamp: two saves with the same fingerprint are the same game state. */
const fingerprint = (s: SaveData) => JSON.stringify({ ...s, savedAt: 0 });

export interface CloudUser { uid: string; name: string; photo: string | null }

type Sdk = Awaited<ReturnType<typeof loadSdk>>;
let sdk: Promise<Sdk> | null = null;

async function loadSdk() {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import("firebase/app"), import("firebase/auth"), import("firebase/firestore"),
  ]);
  const app = initializeApp(CONFIG);
  // the offline cache is shared between tabs, so the game can be open in more than one
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  return { auth, fs, a: auth.getAuth(app), db };
}

const get = () => (sdk ??= loadSdk());
const flag = (on: boolean) => {
  try {
    if (on) localStorage.setItem(SIGNED_IN, "1");
    else localStorage.removeItem(SIGNED_IN);
  } catch {
    // storage blocked
  }
};

class Cloud {
  user: CloudUser | null = null;
  private listeners: ((u: CloudUser | null) => void)[] = [];
  private pending: SaveData | null = null;
  private timer = 0;
  private lastPush = 0;
  /** What the cloud holds now, so an unchanged game is never uploaded again. */
  private lastSent = "";
  /** The best run's earnings, to go on the leaderboard with the next upload (only when it went up). */
  private score = 0;
  /** The leaderboard as last read, kept a few minutes so looking at it again costs no reads. */
  private board: { at: number; rows: ScoreRow[] } | null = null;

  /** Restores a previous sign-in (without loading Firebase for players who never signed in). */
  async start() {
    let used = false;
    try {
      used = localStorage.getItem(SIGNED_IN) === "1";
    } catch {
      // storage blocked
    }
    if (used) await this.listen();
  }

  onChange(cb: (u: CloudUser | null) => void) {
    this.listeners.push(cb);
  }

  private async listen() {
    const { auth, a } = await get();
    await new Promise<void>((done) => {
      let first = true;
      auth.onAuthStateChanged(a, (u) => {
        this.user = u ? { uid: u.uid, name: u.displayName ?? u.email ?? "Player", photo: u.photoURL } : null;
        flag(!!u);
        for (const cb of this.listeners) cb(this.user);
        if (first) {
          first = false;
          done();
        }
      });
    });
  }

  async signIn() {
    const { auth, a } = await get();
    await this.listen();
    const provider = new auth.GoogleAuthProvider();
    // an installed app (standalone) can't always open a popup, so it signs in on the same page
    const standalone = matchMedia("(display-mode: standalone)").matches;
    if (standalone) await auth.signInWithRedirect(a, provider);
    else await auth.signInWithPopup(a, provider);
  }

  async signOut() {
    const { auth, a } = await get();
    await this.flush();
    await auth.signOut(a);
  }

  /** The save stored in the cloud for this player, if any. */
  async pull(): Promise<SaveData | null> {
    if (!this.user) return null;
    const { fs, db } = await get();
    const snap = await fs.getDoc(fs.doc(db, "saves", this.user.uid));
    const raw = snap.exists() ? (snap.data().save as string) : null;
    try {
      const save = raw ? (JSON.parse(raw) as SaveData) : null;
      if (save) this.lastSent = fingerprint(save);
      return save;
    } catch {
      return null;
    }
  }

  /** Uploads a save; `now` skips the throttle (a manual save). Works offline: Firestore sends it later. */
  push(save: SaveData, now = false) {
    if (!this.user) return;
    this.pending = save;
    const since = Date.now() - this.lastPush;
    const wait = Math.max(0, (now ? MANUAL_GAP : THROTTLE) - since);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), wait);
  }

  /** Uploads right away (the page is being closed), if the game changed since the last upload. */
  saveNow(save: SaveData) {
    if (!this.user) return Promise.resolve();
    clearTimeout(this.timer);
    this.pending = save;
    return this.flush();
  }

  /** The best run's earnings; it goes up to the leaderboard with the next cloud save. */
  setScore(earned: number) {
    this.score = Math.max(this.score, Math.floor(earned));
  }

  /**
   * The top of the leaderboard: name and earnings, best first. Read at most once every few minutes
   * (also across page loads, from this device's storage), so watching it costs almost no reads.
   */
  async topScores(): Promise<ScoreRow[] | null> {
    if (!this.board) {
      try {
        const c = JSON.parse(localStorage.getItem(BOARD_CACHE) ?? "null");
        if (c && Array.isArray(c.rows) && Number.isFinite(c.at)) this.board = c;
      } catch {
        // nothing cached
      }
    }
    if (this.board && Date.now() - this.board.at < BOARD_FRESH) return this.board.rows;
    try {
      const { fs, db } = await get();
      const snap = await fs.getDocs(fs.query(fs.collection(db, "scores"), fs.orderBy("score", "desc"), fs.limit(BOARD_SIZE)));
      const rows = snap.docs.map((d) => ({ uid: d.id, name: String(d.data().name ?? "Player").slice(0, 20), score: Number(d.data().score) || 0 }));
      this.board = { at: Date.now(), rows };
      try { localStorage.setItem(BOARD_CACHE, JSON.stringify(this.board)); } catch { /* storage blocked */ }
      return rows;
    } catch {
      return this.board?.rows ?? null;
    }
  }

  /** Puts the best run on the leaderboard if it beats what's there (one write, only when it went up). */
  private async pushScore() {
    if (!this.user || this.score <= 0) return;
    const key = SCORE_SENT + this.user.uid;
    let sent = 0;
    try { sent = Number(localStorage.getItem(key)) || 0; } catch { /* storage blocked */ }
    if (this.score <= sent) return;
    const { fs, db } = await get();
    await fs.setDoc(fs.doc(db, "scores", this.user.uid), { name: firstName(this.user.name).slice(0, 20), score: this.score, updatedAt: fs.serverTimestamp() });
    try { localStorage.setItem(key, String(this.score)); } catch { /* storage blocked */ }
    // our own row in the cached board is up to date too
    if (this.board) {
      const me = this.board.rows.find((r) => r.uid === this.user!.uid);
      if (me) me.score = this.score;
      this.board.rows.sort((a, b) => b.score - a.score);
    }
  }

  async flush() {
    void this.pushScore().catch(() => {});
    const save = this.pending;
    if (!save || !this.user) return;
    this.pending = null;
    const print = fingerprint(save);
    if (print === this.lastSent) return; // nothing changed since the last upload: no write
    this.lastPush = Date.now();
    this.lastSent = print;
    const { fs, db } = await get();
    await fs.setDoc(fs.doc(db, "saves", this.user.uid), { save: JSON.stringify(save), savedAt: save.savedAt ?? Date.now() });
  }

  // ---------------------------------------------------------------- online co-op rooms
  // A room (rooms/{code}) lives for a moment only: the host puts its connection offer in it, the guest
  // its answer, and the host deletes it once the two are connected. The game itself then goes straight
  // between the two computers; Firestore is only used for these 3 writes and a few reads.

  /** Opens a room and calls `onAnswer` once a guest has answered. Returns a function to stop listening. */
  async createRoom(code: string, offer: string, onAnswer: (answer: string, name: string) => void): Promise<() => void> {
    if (!this.user) throw new Error("not signed in");
    const { fs, db } = await get();
    const ref = fs.doc(db, "rooms", code);
    await fs.setDoc(ref, { host: this.user.uid, hostName: firstName(this.user.name), offer, createdAt: fs.serverTimestamp() });
    let answered = false;
    return fs.onSnapshot(ref, (snap) => {
      const d = snap.data();
      if (answered || !d || typeof d.answer !== "string") return;
      answered = true;
      onAnswer(d.answer, typeof d.guestName === "string" ? d.guestName : "Friend");
    }, () => {});
  }

  /** The host's offer in a room, or null when there is no (open) room with this code. */
  async readRoom(code: string): Promise<{ offer: string; name: string } | null> {
    if (!this.user) throw new Error("not signed in");
    const { fs, db } = await get();
    const snap = await fs.getDocFromServer(fs.doc(db, "rooms", code));
    const d = snap.exists() ? snap.data() : null;
    if (!d || typeof d.offer !== "string" || "answer" in d) return null;
    return { offer: d.offer, name: typeof d.hostName === "string" ? d.hostName : "Friend" };
  }

  /** The guest's answer to the host's offer. */
  async answerRoom(code: string, answer: string) {
    if (!this.user) throw new Error("not signed in");
    const { fs, db } = await get();
    await fs.updateDoc(fs.doc(db, "rooms", code), { guest: this.user.uid, guestName: firstName(this.user.name), answer });
  }

  async deleteRoom(code: string) {
    if (!this.user) return;
    const { fs, db } = await get();
    await fs.deleteDoc(fs.doc(db, "rooms", code)).catch(() => {});
  }
}

/** Only the first name goes to the other player. */
/** One line of the leaderboard. */
export interface ScoreRow { uid: string; name: string; score: number }
const BOARD_SIZE = 20;
/** The leaderboard is read again after this long (ms). */
const BOARD_FRESH = 5 * 60 * 1000;
const BOARD_CACHE = "dscminer.board.v1";
/** The score last put on the leaderboard from this device, per player. */
const SCORE_SENT = "dscminer.scoresent.";

const firstName = (name: string) => (name.trim().split(/\s+/)[0] || "Player").slice(0, 40);

export const cloud = new Cloud();
