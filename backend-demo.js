// Backend de demostración: imita a Firebase guardando todo en localStorage.
// Sirve para probar la app (y para el simulador) sin configurar nada.
// Respeta las mismas reglas que Firestore: cada uno lee solo SU asignación.

const DB_KEY = "santa-demo:db";
const SESSION_KEY = "santa-demo:sesion";

const read = () => {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || { users: {}, sorteos: {} }; }
  catch { return { users: {}, sorteos: {} }; }
};
const write = (db) => localStorage.setItem(DB_KEY, JSON.stringify(db));
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 12);
const fail = (code) => { const e = new Error(code); e.code = code; throw e; };

export function createDemoBackend() {
  let listener = () => {};
  let remember = true;
  // Con «Recordarme» la sesión queda en localStorage; si no, solo dura mientras la pestaña esté abierta.
  const saveSession = (email) => {
    sessionStorage.removeItem(SESSION_KEY); localStorage.removeItem(SESSION_KEY);
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, email);
  };
  const current = () => {
    const email = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    const u = email && read().users[email];
    return u ? { uid: u.uid, email, name: u.name, verified: true } : null;
  };
  const me = () => current() || fail("auth/requires-recent-login");
  const draw = (db, id) => db.sorteos[id] || fail("not-found");
  const isOwner = (d) => d.ownerUid === me().uid;
  const isMember = (d) => d.emails.includes(me().email);
  const pub = (id, d) => {
    const { participantes, asignaciones, ...rest } = d;
    return { id, ...rest };
  };

  return {
    mode: "demo",
    supportsGoogle: false,

    onUser(cb) { listener = cb; setTimeout(() => cb(current()), 0); },

    async signInGoogle() { fail("auth/operation-not-supported-in-this-environment"); },

    async signIn(email, pass) {
      await wait();
      const u = read().users[email];
      if (!u) fail("auth/invalid-credential");
      if (u.pass !== pass) fail("auth/invalid-credential");
      saveSession(email);
      listener(current());
    },

    async signUp(name, email, pass) {
      await wait();
      const db = read();
      if (db.users[email]) fail("auth/email-already-in-use");
      if (pass.length < 6) fail("auth/weak-password");
      db.users[email] = { uid: uid(), name, pass };
      write(db);
      saveSession(email);
      listener(current());
    },

    async resetPassword() { await wait(); },
    async resendVerification() { await wait(); },
    async refreshUser() { return current(); },
    async setRemember(r) { remember = r; const u = current(); if (u) saveSession(u.email); },
    async signOut() { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); listener(null); },

    async getProfile() { await wait(); return { foto: read().users[me().email].foto || "" }; },
    async saveProfile({ foto }) {
      await wait();
      const db = read();
      db.users[me().email].foto = foto;
      write(db);
    },

    async listMine() {
      await wait();
      const db = read(), u = me();
      const all = Object.entries(db.sorteos);
      return {
        organized: all.filter(([, d]) => d.ownerUid === u.uid).map(([id, d]) => pub(id, d)),
        participating: all.filter(([, d]) => d.emails.includes(u.email)).map(([id, d]) => pub(id, d)),
      };
    },

    async createDraw(info, people, pairs) {
      await wait();
      const db = read(), u = me();
      const id = uid();
      db.sorteos[id] = {
        ...info, ownerUid: u.uid, ownerEmail: u.email, ownerNombre: u.name,
        emails: people.map((p) => p.email), creado: Date.now(), sorteadoEn: Date.now(),
        participantes: Object.fromEntries(people.map((p) => [p.email, { email: p.email, nombre: p.name, deseos: "", vistoEn: null }])),
        asignaciones: assignmentsFrom(people, pairs),
      };
      write(db);
      return id;
    },

    async getDraw(id) {
      await wait(60);
      const d = read().sorteos[id];
      if (!d) return null;
      if (!isOwner(d) && !isMember(d)) fail("permission-denied");
      return pub(id, d);
    },

    async getParticipants(id) {
      const d = draw(read(), id);
      if (!isOwner(d) && !isMember(d)) fail("permission-denied");
      return Object.values(d.participantes);
    },

    async getMyAssignment(id) {
      await wait(60);
      const d = draw(read(), id);
      return d.asignaciones[me().email] || null;
    },

    async getAllAssignments(id) {
      const d = draw(read(), id);
      if (!isOwner(d)) fail("permission-denied");
      return Object.values(d.asignaciones);
    },

    async saveWish(id, text) {
      await wait();
      const db = read(); const d = draw(db, id);
      d.participantes[me().email].deseos = text;
      write(db);
    },

    async markSeen(id) {
      const db = read(); const d = draw(db, id); const p = d.participantes[me().email];
      if (p && !p.vistoEn) { p.vistoEn = Date.now(); write(db); }
    },

    async redraw(id, pairs, people) {
      await wait();
      const db = read(); const d = draw(db, id);
      if (!isOwner(d)) fail("permission-denied");
      d.asignaciones = assignmentsFrom(people, pairs);
      Object.values(d.participantes).forEach((p) => { p.vistoEn = null; });
      d.sorteadoEn = Date.now();
      d.chats = {};
      write(db);
    },

    // Chat anónimo (misma lógica que las reglas de Firestore).
    subscribeChat(id, para, cb) {
      let last = "";
      const tick = () => {
        try {
          const d = read().sorteos[id];
          const mine = d && d.asignaciones[me().email];
          if (!d || !(me().email === para || (mine && mine.para === para))) return;
          const msgs = (d.chats && d.chats[para]) || [];
          const sig = JSON.stringify(msgs);
          if (sig !== last) { last = sig; cb(msgs); }
        } catch {}
      };
      tick();
      const t = setInterval(tick, 700);
      return () => clearInterval(t);
    },
    async sendChat(id, para, msg) {
      await wait(60);
      const db = read(); const d = draw(db, id);
      const mine = d.asignaciones[me().email];
      const okText = typeof msg.texto === "string" && msg.texto.length > 0 && msg.texto.length <= 500;
      const asSanta = msg.de === "santa" && mine && mine.para === para && okText && Number.isInteger(msg.adorno);
      const asRegalado = msg.de === "regalado" && me().email === para && okText;
      if (!asSanta && !asRegalado) fail("permission-denied");
      d.chats = d.chats || {};
      (d.chats[para] = d.chats[para] || []).push(asSanta
        ? { id: uid(), de: "santa", texto: msg.texto, adorno: msg.adorno, en: Date.now() }
        : { id: uid(), de: "regalado", texto: msg.texto, en: Date.now() });
      write(db);
    },
    async deleteChat(id, para, msgId) {
      await wait(60);
      const db = read(); const d = draw(db, id);
      const list = (d.chats && d.chats[para]) || [];
      const m = list.find((x) => x.id === msgId);
      if (!m) return;
      const mine = d.asignaciones[me().email];
      const ok = (m.de === "santa" && mine && mine.para === para) || (m.de === "regalado" && me().email === para) || isOwner(d);
      if (!ok) fail("permission-denied");
      d.chats[para] = list.filter((x) => x.id !== msgId);
      write(db);
    },

    async deleteDraw(id) {
      await wait();
      const db = read(); const d = draw(db, id);
      if (!isOwner(d)) fail("permission-denied");
      delete db.sorteos[id];
      write(db);
    },
  };
}

function assignmentsFrom(people, pairs) {
  const name = (e) => people.find((p) => p.email === e).name;
  return Object.fromEntries(Object.entries(pairs).map(([de, para]) => [de, { de, deNombre: name(de), para, paraNombre: name(para) }]));
}
