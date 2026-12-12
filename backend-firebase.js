// Backend real: Firebase Authentication + Cloud Firestore.
// Las reglas de seguridad (firestore.rules) garantizan que cada persona
// solo pueda leer SU asignación. Ver FIREBASE.md para configurarlo.

const V = "10.14.1";
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export async function createFirebaseBackend(config) {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-auth.js`),
    import(`${CDN}/firebase-firestore.js`),
  ]);

  const app = initializeApp(config);
  const auth = A.getAuth(app);
  auth.languageCode = "es";
  const db = F.getFirestore(app);
  const { doc, collection } = F;

  // En desarrollo (simulaciones locales) se puede apuntar a los emuladores.
  if (config.emulators) {
    A.connectAuthEmulator(auth, config.emulators.auth, { disableWarnings: true });
    const [h, p] = config.emulators.firestore.split(":");
    F.connectFirestoreEmulator(db, h, Number(p));
  }

  const appUrl = () => location.origin + location.pathname;
  const toUser = (u) => u && {
    uid: u.uid,
    email: (u.email || "").toLowerCase(),
    name: u.displayName || (u.email || "").split("@")[0],
    verified: u.emailVerified,
  };
  const me = () => {
    if (!auth.currentUser) { const e = new Error("sin sesión"); e.code = "auth/requires-recent-login"; throw e; }
    return toUser(auth.currentUser);
  };
  const withId = (s) => ({ id: s.id, ...s.data() });
  const assignmentsFrom = (people, pairs) => {
    const name = (e) => people.find((p) => p.email === e).name;
    return Object.entries(pairs).map(([de, para]) => ({ de, deNombre: name(de), para, paraNombre: name(para) }));
  };

  // Borra todos los mensajes de los chats del sorteo (al re-sortear o borrar).
  async function clearChats(ref, emails) {
    const snaps = await Promise.all(emails.map((e) => F.getDocs(collection(ref, "chats", e, "mensajes"))));
    const refs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
    for (let i = 0; i < refs.length; i += 450) {
      const b = F.writeBatch(db);
      refs.slice(i, i + 450).forEach((r) => b.delete(r));
      await b.commit();
    }
  }

  return {
    mode: "firebase",
    supportsGoogle: true,

    onUser(cb) { A.onAuthStateChanged(auth, (u) => cb(toUser(u))); },

    async signInGoogle() {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      try { await A.signInWithPopup(auth, provider); }
      catch (e) {
        if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
          await A.signInWithRedirect(auth, provider);
        } else throw e;
      }
    },

    async signIn(email, pass) { await A.signInWithEmailAndPassword(auth, email, pass); },

    async signUp(name, email, pass) {
      const { user } = await A.createUserWithEmailAndPassword(auth, email, pass);
      await A.updateProfile(user, { displayName: name });
      await A.sendEmailVerification(user, { url: appUrl() });
    },

    async resetPassword(email) { await A.sendPasswordResetEmail(auth, email, { url: appUrl() }); },
    async resendVerification() { await A.sendEmailVerification(auth.currentUser, { url: appUrl() }); },

    async refreshUser() {
      await A.reload(auth.currentUser);
      await auth.currentUser.getIdToken(true); // para que las reglas vean email_verified actualizado
      return toUser(auth.currentUser);
    },

    // «Recordarme»: la sesión sobrevive al cerrar el navegador (local) o no (session).
    async setRemember(r) { await A.setPersistence(auth, r ? A.browserLocalPersistence : A.browserSessionPersistence); },
    async signOut() { await A.signOut(auth); },

    // Perfil: la foto se guarda en usuarios/{uid} (solo la ve y la cambia su dueño).
    // Es un texto: "preset:<nombre>" para los avatares de la app, o una imagen chica en data URL.
    async getProfile() {
      const snap = await F.getDoc(doc(db, "usuarios", me().uid));
      return snap.exists() ? snap.data() : {};
    },
    async saveProfile({ foto }) {
      await F.setDoc(doc(db, "usuarios", me().uid), { foto, actualizado: Date.now() });
    },

    async listMine() {
      const u = me();
      const col = collection(db, "sorteos");
      const [own, mine] = await Promise.all([
        F.getDocs(F.query(col, F.where("ownerUid", "==", u.uid))),
        F.getDocs(F.query(col, F.where("emails", "array-contains", u.email))),
      ]);
      return { organized: own.docs.map(withId), participating: mine.docs.map(withId) };
    },

    async createDraw(info, people, pairs) {
      const u = me();
      const ref = doc(collection(db, "sorteos"));
      const b = F.writeBatch(db);
      b.set(ref, {
        ...info, ownerUid: u.uid, ownerEmail: u.email, ownerNombre: u.name,
        emails: people.map((p) => p.email),
        creado: F.serverTimestamp(), sorteadoEn: F.serverTimestamp(),
      });
      people.forEach((p) => b.set(doc(ref, "participantes", p.email), { email: p.email, nombre: p.name, deseos: "", vistoEn: null }));
      assignmentsFrom(people, pairs).forEach((a) => b.set(doc(ref, "asignaciones", a.de), a));
      await b.commit();
      return ref.id;
    },

    async getDraw(id) {
      const s = await F.getDoc(doc(db, "sorteos", id));
      return s.exists() ? withId(s) : null;
    },

    async getParticipants(id) {
      const s = await F.getDocs(collection(db, "sorteos", id, "participantes"));
      return s.docs.map((d) => d.data());
    },

    async getMyAssignment(id) {
      const s = await F.getDoc(doc(db, "sorteos", id, "asignaciones", me().email));
      return s.exists() ? s.data() : null;
    },

    async getAllAssignments(id) {
      const s = await F.getDocs(collection(db, "sorteos", id, "asignaciones"));
      return s.docs.map((d) => d.data());
    },

    async saveWish(id, text) {
      await F.updateDoc(doc(db, "sorteos", id, "participantes", me().email), { deseos: text });
    },

    async markSeen(id) {
      const ref = doc(db, "sorteos", id, "participantes", me().email);
      const s = await F.getDoc(ref);
      if (s.exists() && !s.data().vistoEn) await F.updateDoc(ref, { vistoEn: F.serverTimestamp() });
    },

    async redraw(id, pairs, people) {
      const ref = doc(db, "sorteos", id);
      const b = F.writeBatch(db);
      assignmentsFrom(people, pairs).forEach((a) => b.set(doc(ref, "asignaciones", a.de), a));
      people.forEach((p) => b.update(doc(ref, "participantes", p.email), { vistoEn: null }));
      b.update(ref, { sorteadoEn: F.serverTimestamp() });
      await b.commit();
      await clearChats(ref, people.map((p) => p.email));
    },

    /* Chat anónimo: uno por persona que recibe el regalo, en chats/{mailDelQueRecibe}.
       Los mensajes no guardan quién los escribió: solo «santa» (una frase de la lista,
       por número) o «regalado» (texto libre). Las reglas lo hacen cumplir. */
    subscribeChat(id, para, cb, onError) {
      const q = F.query(collection(db, "sorteos", id, "chats", para, "mensajes"), F.orderBy("en"));
      return F.onSnapshot(q,
        (snap) => cb(snap.docs.map((d) => {
          const m = d.data({ serverTimestamps: "estimate" });
          return { id: d.id, de: m.de, texto: m.texto, frase: m.frase, adorno: m.adorno, en: m.en ? m.en.toMillis() : Date.now() };
        })),
        onError);
    },
    async sendChat(id, para, msg) {
      const data = msg.de === "santa"
        ? { de: "santa", texto: msg.texto, adorno: msg.adorno, en: F.serverTimestamp() }
        : { de: "regalado", texto: msg.texto, en: F.serverTimestamp() };
      await F.addDoc(collection(db, "sorteos", id, "chats", para, "mensajes"), data);
    },
    // Cada uno borra solo lo que mandó (las reglas lo verifican por el rol: santa o regalado).
    async deleteChat(id, para, msgId) {
      await F.deleteDoc(doc(db, "sorteos", id, "chats", para, "mensajes", msgId));
    },

    async deleteDraw(id) {
      const ref = doc(db, "sorteos", id);
      const [parts, asigs] = await Promise.all([
        F.getDocs(collection(ref, "participantes")),
        F.getDocs(collection(ref, "asignaciones")),
      ]);
      await clearChats(ref, parts.docs.map((d) => d.id));
      const b = F.writeBatch(db);
      parts.docs.forEach((d) => b.delete(d.ref));
      asigs.docs.forEach((d) => b.delete(d.ref));
      await b.commit();
      await F.deleteDoc(ref);
    },
  };
}
