/* Santa Secreto — cada participante entra con su mail y ve a quién le regala.
   Backend: Firebase (si firebase-config.js está completo) o modo demostración. */
import { createDemoBackend } from "./backend-demo.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter((k) => k != null));
  return n;
};
const img = (src, className = "ico") => el("img", { src, alt: "", className });
const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const normEmail = (s) => s.trim().toLowerCase();
const appUrl = () => location.origin + location.pathname;

const params = new URLSearchParams(location.search);
const useFirebase = !!window.FIREBASE_CONFIG && !params.has("demo");
let api;
let user = null;
let ready = false;

/* ================= Arranque ================= */
async function boot() {
  try {
    if (useFirebase) {
      const { createFirebaseBackend } = await import("./backend-firebase.js");
      api = await createFirebaseBackend(window.FIREBASE_CONFIG);
    } else {
      api = createDemoBackend();
      $("#demo-banner").classList.remove("hidden");
    }
  } catch (e) {
    console.error(e);
    loading("No se pudo conectar. Revisá tu conexión y recargá la página.");
    return;
  }
  if (!api.supportsGoogle) {
    $("#btn-google").classList.add("hidden");
    $("#auth-divider").classList.add("hidden");
  }
  await bioReady;
  api.onUser((u) => {
    user = u;
    document.body.dataset.auth = u ? "in" : "out";
    // Recién entró con su contraseña o Google: no le pedimos la huella en esta sesión.
    if (u && sessionStorage.getItem(JUST_IN_KEY)) { sessionStorage.setItem(UNLOCK_KEY, u.uid); sessionStorage.removeItem(JUST_IN_KEY); }
    if (u) loadFoto(); else foto = "";
    ready = true;
    route();
  });
  addEventListener("hashchange", route);
}

/* ================= Navegación ================= */
const go = (hash) => { if (location.hash === "#" + hash) route(); else location.hash = hash; };
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-go]");
  if (t) go(t.dataset.go);
});

function show(view) {
  if (view !== "ver") stopChat();
  document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
  const id = view === "inicio" ? "home" : view;
  $("#view-" + id).classList.remove("hidden");
  document.body.dataset.view = id;
  window.scrollTo({ top: 0 });
}
function loading(msg = "Cargando…") { $("#loading-msg").textContent = msg; show("cargando"); }

async function route() {
  if (!ready) return loading();
  const [name, id] = (location.hash.slice(1) || "inicio").split("/");
  // Sin sesión, después del intro se va directo a entrar o crear cuenta.
  if (!user && name !== "entrar") {
    if (name !== "inicio") sessionStorage.setItem("santa-despues", location.hash);
    return go("entrar");
  }
  if (user && !user.verified && name !== "verificar") return go("verificar");
  // Sesión recordada con huella activada: primero hay que desbloquear.
  if (user && user.verified && bioLocked()) return renderLock();
  if (user && user.verified && (name === "entrar" || name === "verificar")) {
    const next = sessionStorage.getItem("santa-despues");
    sessionStorage.removeItem("santa-despues");
    return go(next ? next.slice(1) : "inicio");
  }

  try {
    if (name === "inicio") return await renderHome();
    if (name === "entrar") return renderAuth();
    if (name === "verificar") return renderVerify();
    if (name === "perfil") return await renderProfile();
    if (name === "nuevo") return renderSetup();
    if (name === "org" && id) return await renderOrg(id);
    if (name === "ver" && id) return await renderMine(id);
    go("inicio");
  } catch (e) {
    console.error(e);
    show("inicio");
    toast(e.code === "permission-denied" ? "No tenés acceso a ese sorteo con este mail" : "Algo salió mal. Probá de nuevo.");
  }
}

/* ================= Inicio ================= */
function fmtDate(iso, long = true) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "short" });
}

async function renderHome() {
  show("inicio");
  paintAvatars();
  offerBio();

  $("#home-name").textContent = user.name;
  $("#home-email").textContent = user.email;
  const { organized, participating } = await api.listMine();
  counts = { org: organized.length, in: participating.length };
  const byDate = (a, b) => (a.fecha || "9").localeCompare(b.fecha || "9");

  $("#my-draws").replaceChildren(...participating.sort(byDate).map((d) =>
    el("li", {},
      el("button", { className: "draw-card card", onclick: () => go("ver/" + d.id) },
        img("assets/regalo.webp", "draw-img"),
        el("span", { className: "draw-txt" },
          el("strong", { textContent: d.evento }),
          el("small", { textContent: [d.fecha && fmtDate(d.fecha, false), d.presupuesto].filter(Boolean).join(" · ") || "Tocá para ver tu resultado" })),
        el("span", { className: "draw-go", textContent: "Ver a quién le regalo ›" })))
  ));
  $("#my-draws-empty").classList.toggle("hidden", participating.length > 0);

  $("#org-section").classList.toggle("hidden", !organized.length);
  $("#org-draws").replaceChildren(...organized.sort(byDate).map((d) =>
    el("li", {},
      el("button", { className: "draw-card card", onclick: () => go("org/" + d.id) },
        img("assets/sorteo.webp", "draw-img"),
        el("span", { className: "draw-txt" },
          el("strong", { textContent: d.evento }),
          el("small", { textContent: `${d.emails.length} participantes` })),
        el("span", { className: "draw-go", textContent: "Administrar ›" })))
  ));
}
$("#btn-logout").addEventListener("click", async () => {
  if (!await ask({ title: "¿Cerrar sesión?", body: "Para volver a entrar vas a necesitar tu mail y contraseña (o Google).", ok: "Cerrar sesión", cancel: "Cancelar" })) return;
  sessionStorage.removeItem(UNLOCK_KEY);
  counts = null;
  await api.signOut();
  go("entrar");
});

/* ================= Entrar / crear cuenta ================= */
let signUpMode = false;
const AUTH_ERRORS = {
  "auth/invalid-credential": "Mail o contraseña incorrectos.",
  "auth/wrong-password": "Mail o contraseña incorrectos.",
  "auth/user-not-found": "No hay una cuenta con ese mail. Tocá «Registrate» abajo.",
  "auth/email-already-in-use": "Ya hay una cuenta con ese mail. Tocá «Iniciá sesión» abajo.",
  "auth/weak-password": "La contraseña tiene que tener al menos 6 caracteres.",
  "auth/invalid-email": "Ese mail no parece válido.",
  "auth/too-many-requests": "Demasiados intentos. Esperá unos minutos.",
  "auth/popup-closed-by-user": "Se cerró la ventana de Google antes de terminar.",
  "auth/network-request-failed": "Sin conexión. Revisá internet y probá de nuevo.",
};
const authMsg = (e) => AUTH_ERRORS[e.code] || "No se pudo entrar. Probá de nuevo.";

function setTab(up) {
  signUpMode = up;
  $("#auth-title").textContent = up ? "Crear cuenta" : "Iniciar sesión";
  $("#auth-switch-q").textContent = up ? "¿Ya tenés cuenta?" : "¿No tenés cuenta?";
  $("#auth-switch-btn").textContent = up ? "Iniciá sesión" : "Registrate";
  $("#lbl-name").classList.toggle("hidden", !up);
  $("#btn-forgot").classList.toggle("hidden", up);
  $("#auth-submit").textContent = up ? "Crear mi cuenta" : "Entrar";
  $("#a-pass").autocomplete = up ? "new-password" : "current-password";
  $("#auth-error").textContent = "";
}
function renderAuth() {
  show("entrar");
  setTab(false);
  const last = localStorage.getItem(LAST_EMAIL_KEY);
  if (last && !$("#a-email").value) $("#a-email").value = last;
  $("#a-remember").checked = localStorage.getItem(REMEMBER_KEY) !== "0";
}
// Guarda la preferencia de «Recordarme» antes de iniciar sesión.
async function applyRemember(email) {
  const r = $("#a-remember").checked;
  localStorage.setItem(REMEMBER_KEY, r ? "1" : "0");
  if (r && email) localStorage.setItem(LAST_EMAIL_KEY, email);
  if (!r) localStorage.removeItem(LAST_EMAIL_KEY);
  try { await api.setRemember(r); } catch (e) { console.warn(e); }
  sessionStorage.setItem(JUST_IN_KEY, "1"); // sobrevive a la redirección de Google
  if (r) sessionStorage.setItem(OFFER_BIO_KEY, "1");
}
$("#auth-switch-btn").addEventListener("click", () => { setTab(!signUpMode); $(signUpMode ? "#a-name" : "#a-email").focus(); });

$("#btn-google").addEventListener("click", async () => {
  try { await applyRemember(); await api.signInGoogle(); }
  catch (e) { sessionStorage.removeItem(JUST_IN_KEY); $("#auth-error").textContent = authMsg(e); }
});

$("#auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#auth-error");
  const name = $("#a-name").value.trim();
  const email = normEmail($("#a-email").value);
  const pass = $("#a-pass").value;
  if (signUpMode && !name) return (err.textContent = "Escribí tu nombre.");
  if (!EMAIL_RE.test(email)) return (err.textContent = "Ese mail no parece válido.");
  if (pass.length < 6) return (err.textContent = "La contraseña tiene que tener al menos 6 caracteres.");
  err.textContent = "";
  const btn = $("#auth-submit"); btn.disabled = true;
  try {
    await applyRemember(email);
    if (signUpMode) await api.signUp(name, email, pass);
    else await api.signIn(email, pass);
    $("#a-pass").value = "";
  } catch (ex) { sessionStorage.removeItem(JUST_IN_KEY); err.textContent = authMsg(ex); }
  finally { btn.disabled = false; }
});

$("#btn-forgot").addEventListener("click", async () => {
  const email = normEmail($("#a-email").value);
  if (!EMAIL_RE.test(email)) return ($("#auth-error").textContent = "Escribí tu mail arriba y tocá de nuevo.");
  try { await api.resetPassword(email); } catch {}
  await ask({ title: "Revisá tu mail", body: `Si hay una cuenta con ${email}, te llega un link para crear una contraseña nueva.`, ok: "Entendido", cancel: null, image: "assets/sobre.webp" });
});

/* ================= Perfil y foto =================
   La foto es "preset:<nombre>" (avatares de la app) o una imagen chica (data URL).
   Se guarda en el perfil de la cuenta y queda en caché en el celular para mostrarse al instante. */
const AVATARS = [
  ["reno", "Reno"], ["muneco", "Muñeco de nieve"], ["pinguino", "Pingüino"], ["oso", "Oso polar"],
  ["galleta", "Galletita de jengibre"], ["duende", "Duende"], ["zorro", "Zorro"], ["gato", "Gato"],
];
const fotoKey = (uid) => "santa-foto:" + uid;
let foto = "";
let counts = null;
const fotoSrc = (f) => !f ? "" : f.startsWith("preset:") ? `assets/avatares/${f.slice(7)}.webp` : f;

function paintAvatar(node) {
  if (!user) return;
  const src = fotoSrc(foto);
  node.replaceChildren(src
    ? el("img", { src, alt: "" })
    : el("span", { className: "avatar-initial", textContent: (user.name || "?").trim().charAt(0).toUpperCase() }));
}
function paintAvatars() { document.querySelectorAll("#home-avatar, #p-avatar").forEach(paintAvatar); }

async function loadFoto() {
  const uid = user.uid;
  foto = localStorage.getItem(fotoKey(uid)) || "";
  paintAvatars();
  if (!user.verified) return;
  try {
    const remote = (await api.getProfile()).foto || "";
    if (user && user.uid === uid && remote && remote !== foto) {
      foto = remote;
      localStorage.setItem(fotoKey(uid), foto);
      paintAvatars(); renderAvatarGrid();
    }
  } catch (e) { console.warn("perfil:", e); }
}

async function setFoto(f) {
  foto = f;
  try { localStorage.setItem(fotoKey(user.uid), f); } catch {}
  paintAvatars(); renderAvatarGrid();
  vibrate(10);
  try { await api.saveProfile({ foto: f }); toast("¡Foto actualizada!"); }
  catch (e) { console.warn(e); toast("Se guardó solo en este celular"); }
}

// Recorta al centro y achica la foto a 256×256 para que pese poco.
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const side = Math.min(im.naturalWidth, im.naturalHeight);
      const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
      c.getContext("2d").drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("imagen")); };
    im.src = url;
  });
}
document.querySelectorAll("#p-file, #p-file2").forEach((input) => input.addEventListener("change", async () => {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  try { await setFoto(await resizePhoto(file)); }
  catch { toast("No se pudo usar esa imagen"); }
}));

function renderAvatarGrid() {
  const grid = $("#avatar-grid");
  grid.replaceChildren(...AVATARS.map(([id, label]) => {
    const on = foto === "preset:" + id;
    const b = el("button", { className: "avatar-opt" + (on ? " on" : ""), type: "button", title: label },
      el("img", { src: `assets/avatares/${id}.webp`, alt: label, loading: "lazy" }));
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", on);
    b.addEventListener("click", () => { if (!on) setFoto("preset:" + id); });
    return b;
  }));
}

async function renderProfile() {
  show("perfil");
  $("#p-name").textContent = user.name;
  $("#p-email").textContent = user.email;
  $("#p-data-name").textContent = user.name;
  $("#p-data-email").textContent = user.email;
  paintAvatars(); renderAvatarGrid(); renderBioButton();
  const fill = () => {
    $("#p-data-in").textContent = counts.in === 1 ? "1 sorteo" : `${counts.in} sorteos`;
    $("#p-data-org").textContent = counts.org === 1 ? "1 sorteo" : `${counts.org} sorteos`;
  };
  if (counts) fill();
  try {
    const { organized, participating } = await api.listMine();
    counts = { org: organized.length, in: participating.length };
    fill();
  } catch (e) { console.warn(e); }
}

/* ================= Huella (WebAuthn) =================
   Con «Recordarme», la sesión queda guardada en el celular. Si además se activa la
   huella, al abrir la app se pide la huella (o el bloqueo de pantalla) del propio
   celular antes de mostrar nada. La huella nunca sale del teléfono: el navegador
   solo confirma que la persona la validó. */
const REMEMBER_KEY = "santa-recordar";
const LAST_EMAIL_KEY = "santa-ultimo-mail";
const OFFER_BIO_KEY = "santa-ofrecer-huella";
const UNLOCK_KEY = "santa-desbloqueado";
const bioKey = (uid) => "santa-huella:" + uid;
const bioNoKey = (uid) => "santa-huella-no:" + uid;
const JUST_IN_KEY = "santa-recien";
let bioAvailable = false;
const bioReady = (async () => {
  try {
    bioAvailable = !!window.PublicKeyCredential &&
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch { bioAvailable = false; }
})();
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bioId = () => user && localStorage.getItem(bioKey(user.uid));
const bioLocked = () => bioAvailable && !!bioId() && sessionStorage.getItem(UNLOCK_KEY) !== user.uid;
const randomBytes = () => crypto.getRandomValues(new Uint8Array(32));

async function bioEnroll() {
  const cred = await navigator.credentials.create({ publicKey: {
    rp: { name: "Santa Secreto" },
    user: { id: new TextEncoder().encode(user.uid).slice(0, 64), name: user.email, displayName: user.name },
    challenge: randomBytes(),
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
    attestation: "none",
    timeout: 60000,
  } });
  localStorage.setItem(bioKey(user.uid), toB64(cred.rawId));
  localStorage.removeItem(bioNoKey(user.uid));
  sessionStorage.setItem(UNLOCK_KEY, user.uid);
  // La huella solo sirve si la sesión queda guardada en este celular.
  localStorage.setItem(REMEMBER_KEY, "1");
  try { await api.setRemember(true); } catch (e) { console.warn(e); }
}
async function bioVerify() {
  const a = await navigator.credentials.get({ publicKey: {
    challenge: randomBytes(),
    allowCredentials: [{ type: "public-key", id: fromB64(bioId()), transports: ["internal"] }],
    userVerification: "required",
    timeout: 60000,
  } });
  // Bit UV de authenticatorData: el celular verificó a la persona (huella, cara o PIN).
  if (!(new Uint8Array(a.response.authenticatorData)[32] & 4)) throw new Error("sin verificación");
  sessionStorage.setItem(UNLOCK_KEY, user.uid);
}
const bioErrMsg = (e) => e && e.name === "NotAllowedError"
  ? "No se pudo validar. Probá de nuevo."
  : "Este navegador no permite usar la huella acá.";

function renderLock() {
  show("bloqueo");
  $("#lock-name").textContent = user.name;
  $("#lock-error").textContent = "";
}
$("#btn-unlock").addEventListener("click", async () => {
  try { await bioVerify(); vibrate(15); route(); }
  catch (e) { $("#lock-error").textContent = bioErrMsg(e); }
});
$("#btn-lock-other").addEventListener("click", async () => {
  sessionStorage.removeItem(UNLOCK_KEY);
  await api.signOut();
  go("entrar");
});

function renderBioButton() {
  $("#p-bio-card").classList.toggle("hidden", !bioAvailable);
  $("#btn-bio-txt").textContent = bioId() ? "Desactivar huella" : "Entrar con huella";
}
$("#btn-bio").addEventListener("click", async () => {
  if (bioId()) {
    localStorage.removeItem(bioKey(user.uid));
    localStorage.setItem(bioNoKey(user.uid), "1");
    toast("Listo, ya no se pide la huella");
  } else {
    try { await bioEnroll(); toast("¡Listo! La próxima vez entrás con tu huella"); }
    catch (e) { toast(bioErrMsg(e)); }
  }
  renderBioButton();
});
// Después de entrar con «Recordarme», ofrece activar la huella una sola vez.
async function offerBio() {
  if (!sessionStorage.getItem(OFFER_BIO_KEY)) return;
  sessionStorage.removeItem(OFFER_BIO_KEY);
  if (!bioAvailable || bioId() || localStorage.getItem(bioNoKey(user.uid))) return;
  const ok = await ask({
    title: "¿Entrar con tu huella?",
    body: "La próxima vez que abras la app en este celular, entrás con tu huella sin escribir la contraseña.",
    ok: "Sí, activar", cancel: "Ahora no", image: "assets/llave.webp",
  });
  if (!ok) { localStorage.setItem(bioNoKey(user.uid), "1"); return; }
  try { await bioEnroll(); toast("¡Listo! La próxima vez entrás con tu huella"); }
  catch (e) { toast(bioErrMsg(e)); }
  renderBioButton();
}

/* ================= Verificar mail ================= */
function renderVerify() { show("verificar"); $("#verify-email").textContent = user.email; }
$("#btn-verified").addEventListener("click", async () => {
  const u = await api.refreshUser();
  if (u && u.verified) { user = u; route(); }
  else toast("Todavía no figura confirmado. Abrí el link del mail.");
});
$("#btn-resend").addEventListener("click", async () => {
  try { await api.resendVerification(); toast("Te lo mandamos de nuevo"); }
  catch (e) { toast(authMsg(e)); }
});
$("#btn-other").addEventListener("click", async () => { await api.signOut(); go("entrar"); });

/* ================= Nuevo sorteo ================= */
let form = null;
const draftKey = () => "santa-borrador:" + (user ? user.uid : "");
function saveDraft() { try { localStorage.setItem(draftKey(), JSON.stringify(form)); } catch {} }
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(draftKey())); } catch { return null; }
}

function renderSetup() {
  show("nuevo");
  form = loadDraft() || {
    evento: "", presupuesto: "", fecha: "", mensaje: "",
    people: [{ name: user.name, email: user.email }], exclusions: [],
  };
  $("#f-event").value = form.evento;
  $("#f-budget").value = form.presupuesto;
  $("#f-date").value = form.fecha;
  $("#f-msg").value = form.mensaje;
  $("#setup-error").textContent = "";
  renderPeople();
}
[["event", "evento"], ["budget", "presupuesto"], ["date", "fecha"], ["msg", "mensaje"]].forEach(([id, k]) =>
  $("#f-" + id).addEventListener("input", (e) => { form[k] = e.target.value; saveDraft(); }));

const nameOf = (email) => (form.people.find((p) => p.email === email) || {}).name || email;
let freshEmail = null;

function renderPeople() {
  $("#people").replaceChildren(...form.people.map((p) => {
    const del = el("button", { type: "button", className: "icon-btn", textContent: "✕", title: "Quitar" });
    del.setAttribute("aria-label", "Quitar a " + p.name);
    del.addEventListener("click", () => {
      form.people = form.people.filter((x) => x.email !== p.email);
      form.exclusions = form.exclusions.filter(([a, b]) => a !== p.email && b !== p.email);
      saveDraft(); renderPeople();
    });
    const you = user && p.email === user.email ? el("span", { className: "tag", textContent: "vos" }) : null;
    return el("li", { className: p.email === freshEmail ? "new" : "" },
      el("span", { className: "p-txt" }, el("span", { className: "name", textContent: p.name }, you), el("small", { textContent: p.email })),
      del);
  }));
  freshEmail = null;
  $("#count").textContent = form.people.length;

  const opts = () => form.people.map((p) => el("option", { value: p.email, textContent: p.name }));
  $("#f-ex-a").replaceChildren(...opts());
  $("#f-ex-b").replaceChildren(...opts());
  if (form.people[1]) $("#f-ex-b").value = form.people[1].email;

  $("#exclusions").replaceChildren(...form.exclusions.map((pair, i) => {
    const del = el("button", { type: "button", className: "icon-btn", textContent: "✕" });
    del.setAttribute("aria-label", "Quitar exclusión");
    del.addEventListener("click", () => { form.exclusions.splice(i, 1); saveDraft(); renderPeople(); });
    return el("li", {}, nameOf(pair[0]), img("assets/bastones.webp"), nameOf(pair[1]), del);
  }));
}

function addPerson() {
  const err = $("#setup-error");
  const name = $("#f-name").value.trim();
  const email = normEmail($("#f-mail").value);
  if (!name) { err.textContent = "Escribí el nombre."; return $("#f-name").focus(); }
  if (!EMAIL_RE.test(email)) { err.textContent = `Revisá el mail de ${name}.`; return $("#f-mail").focus(); }
  if (form.people.some((p) => p.email === email)) { err.textContent = "Ese mail ya está en la lista."; return $("#f-mail").focus(); }
  err.textContent = "";
  form.people.push({ name: name.slice(0, 30), email });
  freshEmail = email;
  $("#f-name").value = ""; $("#f-mail").value = "";
  $("#f-name").focus();
  saveDraft(); renderPeople();
}
$("#btn-add").addEventListener("click", addPerson);
$("#f-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#f-mail").focus(); } });
$("#f-mail").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addPerson(); } });

$("#btn-ex").addEventListener("click", () => {
  const a = $("#f-ex-a").value, b = $("#f-ex-b").value;
  const err = $("#setup-error");
  if (!a || !b || a === b) { err.textContent = "Elegí dos personas distintas."; return; }
  if (form.exclusions.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return;
  err.textContent = "";
  form.exclusions.push([a, b]);
  saveDraft(); renderPeople();
});

$("#setup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("#setup-error");
  if ($("#f-name").value.trim() || $("#f-mail").value.trim()) { addPerson(); if (err.textContent) return; }
  if (!form.evento.trim()) { err.textContent = "Ponele un nombre al sorteo."; $("#f-event").focus(); return; }
  if (form.people.length < 3) { err.textContent = "Necesitás al menos 3 participantes."; return; }
  const pairs = draw(form.people.map((p) => p.email), form.exclusions);
  if (!pairs) { err.textContent = "Con esas exclusiones no hay combinación posible. Quitá alguna."; return; }
  err.textContent = "";
  const btn = $("#btn-draw"); btn.disabled = true;
  try {
    const info = {
      evento: form.evento.trim(), presupuesto: form.presupuesto.trim(), fecha: form.fecha, mensaje: form.mensaje.trim(),
      exclusiones: form.exclusions.map(([a, b]) => ({ a, b })),
    };
    const id = await api.createDraw(info, form.people, pairs);
    localStorage.removeItem(draftKey());
    vibrate([30, 40, 30]);
    confetti();
    go("org/" + id);
  } catch (ex) {
    console.error(ex);
    err.textContent = "No se pudo guardar el sorteo. Probá de nuevo.";
  } finally { btn.disabled = false; }
});

/* ================= Sorteo (algoritmo) ================= */
function shuffle(a) {
  const r = new Uint32Array(a.length);
  crypto.getRandomValues(r);
  for (let i = a.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Devuelve {giver: receiver} o null si las exclusiones lo hacen imposible. */
function draw(ids, exclusions) {
  const banned = new Set();
  exclusions.forEach(([a, b]) => { banned.add(a + ">" + b); banned.add(b + ">" + a); });
  const ok = (g, r) => g !== r && !banned.has(g + ">" + r);
  for (let attempt = 0; attempt < 50; attempt++) {
    const givers = shuffle([...ids]);
    const used = new Set(), res = {};
    let steps = 0;
    const solve = (i) => {
      if (++steps > 20000) return false;
      if (i === givers.length) return true;
      const g = givers[i];
      for (const r of shuffle([...ids])) {
        if (used.has(r) || !ok(g, r)) continue;
        used.add(r); res[g] = r;
        if (solve(i + 1)) return true;
        used.delete(r); delete res[g];
      }
      return false;
    };
    if (solve(0)) return res;
  }
  return null;
}

/* ================= Organizador ================= */
let orgDraw = null, orgPeople = [];

async function renderOrg(id) {
  loading();
  const d = await api.getDraw(id);
  if (!d) { toast("Ese sorteo ya no existe"); return go("inicio"); }
  if (d.ownerUid !== user.uid) return go("ver/" + id);
  orgDraw = d;
  orgPeople = (await api.getParticipants(id)).sort((a, b) => a.nombre.localeCompare(b.nombre));
  show("org");
  $("#o-title").textContent = d.evento;
  $("#all-results").classList.add("hidden");
  $("#btn-reveal-all").textContent = "Ver todos los resultados";

  const when = d.fecha ? ` el ${fmtDate(d.fecha)}` : "";
  const text = `¡Ya está el sorteo de «${d.evento}»! Entrá con tu mail para ver a quién le regalás${when}: ${appUrl()}`;
  $("#o-mail").href = "mailto:?bcc=" + encodeURIComponent(d.emails.join(",")) +
    "&subject=" + encodeURIComponent("Santa Secreto: " + d.evento) +
    "&body=" + encodeURIComponent(`¡Hola!\n\nYa hicimos el sorteo de «${d.evento}». Entrá a la app con este mismo mail para ver a quién le regalás y escribir tu lista de deseos:\n\n${appUrl()}\n\n${d.presupuesto ? "Presupuesto: " + d.presupuesto + "\n" : ""}${d.fecha ? "Fecha: " + fmtDate(d.fecha) + "\n" : ""}${d.mensaje ? "\n" + d.mensaje + "\n" : ""}\n¡Shhh! No se lo cuentes a nadie.`);
  $("#o-wa").href = "https://wa.me/?text=" + encodeURIComponent(text);

  const seen = orgPeople.filter((p) => p.vistoEn).length;
  $("#o-seen").textContent = `${seen} de ${orgPeople.length} ya entraron`;
  $("#o-people").replaceChildren(...orgPeople.map((p) =>
    el("li", { className: "card" + (p.vistoEn ? " seen" : "") },
      el("span", { className: "p-txt" }, el("strong", { textContent: p.nombre }), el("small", { textContent: p.email })),
      p.vistoEn
        ? el("span", { className: "status ok" }, img("assets/sello.webp", "ico ico-lg"), "Ya vio su resultado")
        : el("span", { className: "status", textContent: "Todavía no entró" }))
  ));
}

$("#o-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(appUrl()); toast("Link copiado"); }
  catch { await ask({ title: "Copiá este link", body: appUrl(), ok: "Listo", cancel: null, selectable: true }); }
});

$("#btn-reveal-all").addEventListener("click", async () => {
  const box = $("#all-results");
  if (!box.classList.contains("hidden")) {
    box.classList.add("hidden");
    $("#btn-reveal-all").textContent = "Ver todos los resultados";
    return;
  }
  if (!(await ask({ title: "¿Ver todos los resultados?", body: "Vas a saber quién le regala a quién y se arruina tu sorpresa.", ok: "Sí, mostrar", image: "assets/duende-ojos.webp" }))) return;
  const all = await api.getAllAssignments(orgDraw.id);
  box.replaceChildren(...all.sort((a, b) => a.deNombre.localeCompare(b.deNombre)).map((a) => el("li", { textContent: `${a.deNombre} → ${a.paraNombre}` })));
  box.classList.remove("hidden");
  $("#btn-reveal-all").textContent = "Ocultar resultados";
});

$("#btn-redraw").addEventListener("click", async () => {
  const anySeen = orgPeople.some((p) => p.vistoEn);
  if (!(await ask({
    title: "¿Volver a sortear?",
    body: anySeen ? "Algunos ya vieron su resultado. Si volvés a sortear, les va a tocar otra persona y conviene avisarles." : "Se hace un sorteo nuevo con los mismos participantes.",
    ok: "Sortear de nuevo", image: "assets/sorteo.webp",
  }))) return;
  const ex = (orgDraw.exclusiones || []).map(({ a, b }) => [a, b]);
  const pairs = draw(orgPeople.map((p) => p.email), ex);
  if (!pairs) return toast("No se pudo sortear");
  await api.redraw(orgDraw.id, pairs, orgPeople.map((p) => ({ name: p.nombre, email: p.email })));
  confetti(); toast("¡Nuevo sorteo hecho!");
  renderOrg(orgDraw.id);
});

$("#btn-delete").addEventListener("click", async () => {
  if (!(await ask({ title: "¿Borrar el sorteo?", body: "Nadie va a poder ver su resultado. No se puede deshacer.", ok: "Borrar", image: "assets/bastones.webp" }))) return;
  await api.deleteDraw(orgDraw.id);
  toast("Sorteo borrado");
  go("inicio");
});

/* ================= Mi resultado ================= */
let mineId = null;

/* ================= Chat anónimo =================
   Cada Santa charla con la persona a la que le regala, sin que se sepa quién es.
   Lo que escribe el Santa se respeta y la app le suma un toque de Papá Noel
   («¡Jo, jo, jo!» al principio o al final). Cada uno puede borrar lo que mandó.
   SANTA_FRASES queda para mostrar mensajes viejos (antes el Santa solo mandaba frases).
   IMPORTANTE: no reordenar ni borrar frases ni adornos (los mensajes guardan su posición). */
const SANTA_FRASES = [
  /* 0-5 saludos */
  "¡Jo, jo, jo! ¡Feliz Navidad!",
  "¡Jo, jo, jo! ¿Te portaste bien este año?",
  "¡Hola, hola! Te escribo desde el Polo Norte.",
  "¡Jo, jo, jo! Qué lindo leerte.",
  "¡Saludos desde mi taller lleno de duendes!",
  "¡Jo, jo, jo! Acá Papá Noel, reportándose.",
  /* 6-11 preguntas */
  "Eso es un secreto entre los duendes y yo.",
  "Mis renos no me dejan contarte nada… ¡jo, jo, jo!",
  "Lo vas a descubrir la noche del 24.",
  "Un buen Santa nunca revela sus secretos.",
  "Mmm… dejame consultarlo con Rodolfo.",
  "¿Quién soy? Solo un señor de barba blanca… ¡jo, jo, jo!",
  /* 12-14 gracias */
  "¡Gracias a vos! Los duendes ya están trabajando.",
  "¡Jo, jo, jo! El placer es todo mío.",
  "Tu mensaje derritió la nieve de mi trineo.",
  /* 15-19 regalos y deseos */
  "¡Anotado en mi lista! La reviso dos veces.",
  "Los duendes están envolviendo algo especial…",
  "Mi bolsa de regalos ya está casi llena.",
  "Un pajarito me contó lo que te gusta…",
  "¡Qué buena idea! Se la paso a los duendes.",
  /* 20+ generales */
  "Estoy revisando mi lista… dos veces.",
  "Rodolfo te manda saludos.",
  "Ya estoy preparando el trineo.",
  "¿Vas a dejarme galletitas y leche?",
  "Portate bien, que te estoy mirando…",
  "La magia de la Navidad está en el aire.",
  "Shhh… no le cuentes a nadie que hablamos.",
  "Vengo desde el Polo Norte a toda velocidad.",
  "Mamá Noel te manda un abrazo.",
  "Estoy entrenando a los renos para el gran viaje.",
  "¡Jo, jo, jo! ¡Qué año tan especial!",
  "Hay mucha nieve por acá, pero el trineo está listo.",
  "Los duendes cantan villancicos mientras trabajan.",
  "Recordá: lo mejor de la Navidad es compartir.",
  "¡Jo, jo, jo! Nos vemos muy pronto.",
];
// Adornos de Papá Noel: [posición, texto]. Solo agregar al final.
const ADORNOS = [
  ["pre", "¡Jo, jo, jo!"],
  ["post", "¡Jo, jo, jo!"],
  ["post", "¡Jo, jo, jo! ¡Feliz Navidad!"],
  ["pre", "¡Jo, jo, jo! Desde el Polo Norte:"],
  ["post", "Saludos de Rodolfo. ¡Jo, jo, jo!"],
  ["pre", "¡Jo, jo, jo, jo!"],
  ["post", "¡Jo, jo, jo! Portate bien."],
  ["post", "¡Jo, jo, jo! Los duendes te saludan."],
  ["pre", "¡Jo, jo, jo! Te cuento:"],
  ["post", "¡Jo, jo, jo! — Santa"],
];
let ultimoAdorno = -1;
function elegirAdorno() {
  const ops = ADORNOS.map((_, i) => i).filter((i) => i !== ultimoAdorno);
  ultimoAdorno = ops[Math.floor(Math.random() * ops.length)];
  return ultimoAdorno;
}
// Arma el contenido de la burbuja: texto del Santa + su «¡Jo, jo, jo!».
function bubbleContent(m) {
  if (m.de !== "santa") return [document.createTextNode(m.texto)];
  if (m.texto == null) return [el("em", { className: "jo", textContent: SANTA_FRASES[m.frase] || "¡Jo, jo, jo!" })];
  const [pos, jo] = ADORNOS[m.adorno] || ADORNOS[0];
  const j = el("em", { className: "jo", textContent: jo });
  return pos === "pre" ? [j, document.createTextNode(" " + m.texto)] : [document.createTextNode(m.texto + " "), j];
}

let chat = null; // { id, para, paraNombre, mode, unsubs, msgs: {santa, mine} }
const chatSeenKey = (id) => `santa-chat-visto:${id}:${user.email}`;
function stopChat() {
  if (!chat) return;
  chat.unsubs.forEach((u) => { try { u(); } catch {} });
  chat = null;
}
function openChat(id, mine) {
  stopChat();
  chat = { id, para: mine.para, paraNombre: mine.paraNombre, mode: "santa", unsubs: [], msgs: { santa: [], mine: [] } };
  $("#ct-santa-name").textContent = mine.paraNombre.split(" ")[0];
  $("#chat").classList.remove("hidden");
  const onErr = (e) => { console.warn("chat:", e); $("#chat-body").replaceChildren(el("p", { className: "chat-sys", textContent: "No se pudo cargar el chat. Probá de nuevo más tarde." })); };
  const c = chat;
  // Escucho los dos chats a la vez: el que hablo como Santa y el de mi propio Santa.
  c.unsubs.push(api.subscribeChat(id, mine.para, (m) => { if (chat === c) { c.msgs.santa = m; paintChat(); } }, onErr));
  c.unsubs.push(api.subscribeChat(id, user.email, (m) => { if (chat === c) { c.msgs.mine = m; paintChat(); } }, onErr));
  setChatMode("santa");
}
function setChatMode(mode) {
  chat.mode = mode;
  const santa = mode === "santa";
  $("#ct-santa").classList.toggle("active", santa); $("#ct-santa").setAttribute("aria-selected", santa);
  $("#ct-mine").classList.toggle("active", !santa); $("#ct-mine").setAttribute("aria-selected", !santa);
  $("#chat-av").src = santa ? "assets/regalo.webp" : "assets/duende.webp";
  $("#chat-title").textContent = santa ? chat.paraNombre : "Tu Santa secreto";
  $("#chat-sub").textContent = santa ? "No sabe que sos vos" : "Anónimo · habla como Papá Noel";
  $("#chat-input").placeholder = santa ? "Escribile como Santa…" : "Escribile a tu Santa";
  $("#chat-hint").textContent = santa
    ? "Sos el Santa secreto: tus mensajes salen con un «¡Jo, jo, jo!». Tocá un mensaje tuyo para borrarlo."
    : "Tu Santa sabe quién sos, pero vos no sabés quién es. Tocá un mensaje tuyo para borrarlo.";
  paintChat();
}
const hhmm = (ms) => new Date(ms).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
function paintChat() {
  if (!chat) return;
  const santa = chat.mode === "santa";
  const list = santa ? chat.msgs.santa : chat.msgs.mine;
  const body = $("#chat-body");
  const nodes = list.map((m) => {
    const mineMsg = santa ? m.de === "santa" : m.de === "regalado";
    const b = el("div", { className: "bubble " + (mineMsg ? "out" : "in") + (m.de === "santa" ? " santa" : "") },
      el("span", { className: "bubble-txt" }, ...bubbleContent(m)),
      el("time", { textContent: hhmm(m.en) }));
    if (mineMsg) {
      // Mensaje propio: tocarlo ofrece borrarlo (para los dos).
      b.tabIndex = 0;
      b.setAttribute("role", "button");
      b.setAttribute("aria-label", "Tu mensaje. Tocá para borrarlo");
      b.addEventListener("click", () => borrarMensaje(m));
    }
    return b;
  });
  if (!nodes.length) nodes.push(el("p", { className: "chat-sys", textContent: santa
    ? `Saludá a ${chat.paraNombre.split(" ")[0]}. Nadie sabe quién es quién.`
    : "Todavía no hay mensajes de tu Santa. ¡Escribile algo!" }));
  body.replaceChildren(...nodes);
  body.scrollTop = body.scrollHeight;
  // Punto de «nuevo» en la pestaña de mi Santa.
  const fromSanta = chat.msgs.mine.filter((m) => m.de === "santa").length;
  const key = chatSeenKey(chat.id);
  if (!santa) localStorage.setItem(key, String(fromSanta));
  $("#ct-dot").classList.toggle("hidden", santa ? fromSanta <= Number(localStorage.getItem(key) || 0) : true);
}
async function borrarMensaje(m) {
  if (!chat) return;
  const c = chat, para = c.mode === "santa" ? c.para : user.email;
  const ok = await ask({ title: "¿Borrar este mensaje?", body: "Se borra para los dos y no se puede recuperar.", ok: "Borrar", cancel: "Cancelar" });
  if (!ok || chat !== c) return;
  try { await api.deleteChat(c.id, para, m.id); vibrate(10); }
  catch (e) { console.warn(e); toast("No se pudo borrar. Probá de nuevo."); }
}
$("#ct-santa").addEventListener("click", () => chat && setChatMode("santa"));
$("#ct-mine").addEventListener("click", () => chat && setChatMode("mine"));
$("#chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#chat-input");
  const texto = input.value.trim();
  if (!chat || !texto) return;
  const santa = chat.mode === "santa";
  const msg = santa ? { de: "santa", texto, adorno: elegirAdorno() } : { de: "regalado", texto };
  input.value = "";
  vibrate(8);
  try { await api.sendChat(chat.id, santa ? chat.para : user.email, msg); }
  catch (ex) { console.warn(ex); input.value = texto; toast("No se pudo enviar. Probá de nuevo."); }
});

async function renderMine(id) {
  loading();
  const d = await api.getDraw(id).catch((e) => { if (e.code === "permission-denied") return null; throw e; });
  const mine = d && (await api.getMyAssignment(id));
  if (!d || !mine) {
    await ask({ title: "No estás en este sorteo", body: `Con el mail ${user.email} no figura ningún resultado. Pedile al organizador que revise tu mail.`, ok: "Volver", cancel: null, image: "assets/sobre.webp" });
    return go("inicio");
  }
  mineId = id;
  const people = await api.getParticipants(id);
  const me = people.find((p) => p.email === user.email) || {};
  const receiver = people.find((p) => p.email === mine.para) || {};

  show("ver");
  $("#v-event").textContent = d.evento;
  $("#v-giver").textContent = mine.deNombre;
  $("#v-receiver").textContent = mine.paraNombre;
  $("#v-rname").textContent = mine.paraNombre;
  $("#v-wish").textContent = receiver.deseos || "Todavía no escribió nada. ¡Volvé a mirar más adelante!";
  $("#v-wish").classList.toggle("muted", !receiver.deseos);
  $("#v-budget").textContent = d.presupuesto;
  $("#v-budget-wrap").classList.toggle("hidden", !d.presupuesto);
  $("#v-date").textContent = fmtDate(d.fecha);
  $("#v-date-wrap").classList.toggle("hidden", !d.fecha);
  $("#v-msg").textContent = d.mensaje || "";
  $("#my-wish").value = me.deseos || "";

  $("#chat").classList.add("hidden");
  const gift = $("#gift");
  gift.classList.remove("open", "hidden");
  $("#v-instr").classList.remove("hidden");
  $("#v-result").classList.add("hidden");
  $("#my-wish-form").classList.add("hidden");
  gift.onclick = () => {
    gift.onclick = null;
    gift.classList.add("open");
    vibrate([20, 60, 120]);
    $("#v-instr").classList.add("hidden");
    setTimeout(() => {
      gift.classList.add("hidden");
      $("#v-result").classList.remove("hidden");
      $("#my-wish-form").classList.remove("hidden");
      openChat(id, mine);
      confetti();
    }, 320);
    api.markSeen(id).catch(() => {});
  };
}

$("#my-wish-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#btn-wish"); btn.disabled = true;
  try { await api.saveWish(mineId, $("#my-wish").value.trim().slice(0, 300)); toast("¡Guardado! Tu Santa secreto ya lo puede ver"); }
  catch { toast("No se pudo guardar. Probá de nuevo."); }
  finally { btn.disabled = false; }
});

/* ================= Diálogo propio (en lugar de confirm/prompt) ================= */
function ask({ title, body, ok = "Aceptar", cancel = "Cancelar", selectable = false, image = null }) {
  return new Promise((resolve) => {
    let closed = false;
    const done = (v) => {
      if (closed) return;
      closed = true;
      resolve(v);
      wrap.classList.add("closing");
      setTimeout(() => wrap.remove(), 160);
    };
    const okBtn = el("button", { className: "btn btn-primary", textContent: ok });
    okBtn.addEventListener("click", () => done(true));
    const acts = el("div", { className: "dlg-acts" });
    if (cancel) {
      const no = el("button", { className: "btn btn-ghost", textContent: cancel });
      no.addEventListener("click", () => done(false));
      acts.append(no);
    }
    acts.append(okBtn);
    const box = el("div", { className: "dlg card", role: "dialog" },
      image ? img(image, "dlg-img") : null,
      el("h3", { textContent: title }),
      el("p", { className: "dlg-body" + (selectable ? " sel" : ""), textContent: body }),
      acts);
    box.setAttribute("aria-modal", "true");
    const wrap = el("div", { className: "dlg-wrap" }, box);
    wrap.addEventListener("click", (e) => { if (e.target === wrap) done(false); });
    document.body.append(wrap);
    okBtn.focus();
  });
}

/* ================= Toast y confetti ================= */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
}

function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = $("#confetti"), ctx = c.getContext("2d");
  const dpr = devicePixelRatio || 1;
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = ["#a3202f", "#2f5d45", "#d9a845", "#fbf4e6"];
  const parts = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * 120, y: innerHeight * .45,
    vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4,
    s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - .5) * .3,
    c: colors[(Math.random() * colors.length) | 0],
  }));
  let frame = 0;
  (function tick() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts.forEach((p) => {
      p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.restore();
    });
    if (++frame < 160) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, innerWidth, innerHeight);
  })();
}

/* ================= Intro: la carta sobre la mesa =================
   El video queda en su primer cuadro hasta que se toca la carta. Al terminar,
   su último cuadro coincide con el fondo de la app (assets/carta.jpg). */
function runIntro() {
  const intro = $("#intro"), video = $("#intro-video"), tap = $("#intro-tap"), skip = $("#intro-skip");
  const app = $(".app");
  if (sessionStorage.getItem("santa-intro") || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    intro.remove();
    return;
  }
  intro.classList.remove("hidden");
  app.setAttribute("aria-hidden", "true");
  document.documentElement.style.overflow = "hidden";
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    sessionStorage.setItem("santa-intro", "1");
    document.documentElement.style.overflow = "";
    app.removeAttribute("aria-hidden");
    app.classList.add("enter");
    intro.classList.add("fade");
    setTimeout(() => { video.pause(); intro.remove(); app.classList.remove("enter"); }, 1500);
  };
  tap.addEventListener("click", () => {
    tap.classList.add("hidden");
    skip.classList.remove("hidden");
    vibrate(15);
    video.muted = false;
    video.play().catch(() => { video.muted = true; video.play().catch(finish); });
  }, { once: true });
  skip.addEventListener("click", finish);
  video.addEventListener("ended", finish);
  video.addEventListener("error", finish);
}

/* ================= Detalles mobile ================= */
// Mientras se escribe, la barra inferior fija se oculta para no tapar el campo.
const bar = $(".bottom-bar");
document.addEventListener("focusin", (e) => { if (e.target.matches("input, textarea")) bar.classList.add("hidden"); });
document.addEventListener("focusout", () => {
  setTimeout(() => { if (!document.activeElement.matches("input, textarea")) bar.classList.remove("hidden"); }, 50);
});
// Si una imagen no carga, se oculta sin romper el diseño.
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.style.visibility = "hidden"; }, true);

runIntro();
boot();
