/* Santa Secreto — app 100% estática. El estado del organizador vive en localStorage;
   cada participante recibe un link con su resultado codificado en el hash (#s=...). */
(() => {
  "use strict";

  const STORE = "santa-secreto:v1";
  const $ = (s) => document.querySelector(s);
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };

  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
  let freshIds = new Set();

  let state = load() || { event: "", budget: "", date: "", msg: "", people: [], exclusions: [], pairs: null, sent: {} };

  /* ---------------- Persistencia ---------------- */
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)); } catch { return null; }
  }
  function save() { localStorage.setItem(STORE, JSON.stringify(state)); }

  /* ---------------- Codificación de links ---------------- */
  const KEY = "jo-jo-jo";
  function encode(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    const x = bytes.map((b, i) => b ^ KEY.charCodeAt(i % KEY.length));
    let bin = "";
    x.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decode(str) {
    const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(bin, (c, i) => c.charCodeAt(0) ^ KEY.charCodeAt(i % KEY.length));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  /* ---------------- Sorteo ---------------- */
  const uid = () => Math.random().toString(36).slice(2, 9);
  function shuffle(a) {
    const r = new Uint32Array(a.length);
    crypto.getRandomValues(r);
    for (let i = a.length - 1; i > 0; i--) {
      const j = r[i] % (i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  /** Devuelve {giverId: receiverId} o null si es imposible con las exclusiones. */
  function draw(people, exclusions) {
    const ids = people.map((p) => p.id);
    const banned = new Set();
    exclusions.forEach(([a, b]) => { banned.add(a + ">" + b); banned.add(b + ">" + a); });
    const ok = (g, r) => g !== r && !banned.has(g + ">" + r);

    // Varios intentos con backtracking sobre un orden aleatorio.
    for (let attempt = 0; attempt < 50; attempt++) {
      const givers = shuffle([...ids]);
      const used = new Set();
      const res = {};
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

  /* ---------------- Navegación ---------------- */
  function show(view) {
    document.body.dataset.view = view;
    document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
    $("#view-" + view).classList.remove("hidden");
    window.scrollTo({ top: 0 });
    if (view === "setup") renderSetup();
    if (view === "results") renderResults();
    if (view === "home") $("#btn-resume").classList.toggle("hidden", !state.pairs);
  }
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) show(go.dataset.go);
  });

  /* ---------------- Configuración ---------------- */
  const nameOf = (id) => (state.people.find((p) => p.id === id) || {}).name || "?";

  function renderSetup() {
    $("#f-event").value = state.event;
    $("#f-budget").value = state.budget;
    $("#f-date").value = state.date;
    $("#f-msg").value = state.msg;
    renderPeople();
  }

  function renderPeople() {
    const ul = $("#people");
    ul.replaceChildren(
      ...state.people.map((p) => {
        const wish = el("input", { type: "text", maxLength: 120, placeholder: "Ideas de regalo / talle / gustos (opcional)", value: p.wish || "" });
        wish.setAttribute("aria-label", "Ideas de regalo para " + p.name);
        wish.addEventListener("input", () => { p.wish = wish.value; invalidate(); });
        const del = el("button", { type: "button", className: "icon-btn", textContent: "✕", title: "Quitar" });
        del.setAttribute("aria-label", "Quitar a " + p.name);
        del.addEventListener("click", () => {
          state.people = state.people.filter((x) => x.id !== p.id);
          state.exclusions = state.exclusions.filter(([a, b]) => a !== p.id && b !== p.id);
          invalidate(); renderPeople();
        });
        return el("li", { className: freshIds.has(p.id) ? "new" : "" }, el("span", { className: "name", textContent: p.name }), del, wish);
      })
    );
    freshIds = new Set();
    $("#count").textContent = state.people.length;

    const opts = () => state.people.map((p) => el("option", { value: p.id, textContent: p.name }));
    $("#f-ex-a").replaceChildren(...opts());
    $("#f-ex-b").replaceChildren(...opts());
    if (state.people[1]) $("#f-ex-b").value = state.people[1].id;

    $("#exclusions").replaceChildren(
      ...state.exclusions.map((pair, i) => {
        const del = el("button", { type: "button", className: "icon-btn", textContent: "✕" });
        del.setAttribute("aria-label", "Quitar exclusión");
        del.addEventListener("click", () => { state.exclusions.splice(i, 1); invalidate(); renderPeople(); });
        return el("li", {}, `${nameOf(pair[0])} ✗ ${nameOf(pair[1])}`, del);
      })
    );
  }

  function invalidate() { state.pairs = null; state.sent = {}; save(); }

  function addNames() {
    const input = $("#f-name");
    const names = input.value.split(/[,\n;]/).map((s) => s.trim()).filter(Boolean);
    const err = $("#setup-error");
    err.textContent = "";
    for (const n of names) {
      if (state.people.some((p) => p.name.toLowerCase() === n.toLowerCase())) {
        err.textContent = `“${n}” ya está en la lista.`;
        continue;
      }
      const id = uid();
      freshIds.add(id);
      state.people.push({ id, name: n.slice(0, 30), wish: "" });
    }
    input.value = "";
    input.focus();
    invalidate(); renderPeople();
  }
  $("#btn-add").addEventListener("click", addNames);
  $("#f-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addNames(); } });

  $("#btn-ex").addEventListener("click", () => {
    const a = $("#f-ex-a").value, b = $("#f-ex-b").value;
    const err = $("#setup-error");
    if (!a || !b || a === b) { err.textContent = "Elegí dos personas distintas."; return; }
    if (state.exclusions.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return;
    err.textContent = "";
    state.exclusions.push([a, b]);
    invalidate(); renderPeople();
  });

  ["event", "budget", "date", "msg"].forEach((k) =>
    $("#f-" + k).addEventListener("input", (e) => { state[k] = e.target.value; save(); })
  );

  $("#setup-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const err = $("#setup-error");
    if ($("#f-name").value.trim()) addNames();
    if (!state.event.trim()) { err.textContent = "Ponele un nombre al sorteo."; $("#f-event").focus(); return; }
    if (state.people.length < 3) { err.textContent = "Necesitás al menos 3 participantes."; return; }
    const pairs = draw(state.people, state.exclusions);
    if (!pairs) { err.textContent = "Con esas exclusiones no hay combinación posible. Quitá alguna e intentá de nuevo."; return; }
    err.textContent = "";
    state.pairs = pairs;
    state.sent = {};
    save();
    vibrate([30, 40, 30]);
    show("results");
    confetti();
  });

  /* ---------------- Resultados ---------------- */
  function linkFor(giverId) {
    const r = state.people.find((p) => p.id === state.pairs[giverId]);
    const payload = { e: state.event, g: nameOf(giverId), r: r.name, w: r.wish || "", b: state.budget, d: state.date, m: state.msg };
    return location.origin + location.pathname + "#s=" + encode(payload);
  }

  function renderResults() {
    if (!state.pairs) { show("setup"); return; }
    $("#r-title").textContent = state.event || "¡Sorteo listo!";
    $("#all-results").classList.add("hidden");
    $("#btn-reveal-all").textContent = "Ver todos los resultados";

    $("#links").replaceChildren(
      ...state.people.map((p) => {
        const url = linkFor(p.id);
        const status = el("small", { textContent: state.sent[p.id] ? "✓ Enviado" : "Sin enviar" });
        const markSent = () => { state.sent[p.id] = true; save(); li.classList.add("sent"); status.textContent = "✓ Enviado"; };
        const copy = el("button", { className: "btn btn-light", textContent: "Copiar link" });
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(url); toast("Link de " + p.name + " copiado"); }
          catch { await ask({ title: "Copiá este link", body: url, ok: "Listo", cancel: null, selectable: true }); }
          markSent();
        });
        const text = `🎅 ¡Hola ${p.name}! Ya se hizo el sorteo de "${state.event}". Abrí tu link secreto para ver a quién le regalás: ${url}`;
        const wa = el("a", { className: "btn btn-wa", textContent: "WhatsApp", href: "https://wa.me/?text=" + encodeURIComponent(text), target: "_blank", rel: "noopener" });
        wa.addEventListener("click", markSent);
        const acts = el("div", { className: "acts" });
        // En el celular, la hoja de compartir nativa es la acción principal.
        if (navigator.share) {
          const shareText = `🎅 ¡Hola ${p.name}! Ya se hizo el sorteo de "${state.event}". Abrí tu link secreto para ver a quién le regalás:`;
          const sh = el("button", { className: "btn btn-primary btn-share", textContent: "Enviar link a " + p.name });
          sh.addEventListener("click", () => navigator.share({ title: "Santa Secreto", text: shareText, url }).then(markSent).catch((e) => { if (e && e.name !== "AbortError") copy.click(); }));
          acts.append(sh);
        }
        acts.append(wa, copy);
        const li = el("li", { className: "card" + (state.sent[p.id] ? " sent" : "") },
          el("div", { className: "who" }, el("span", { textContent: p.name }), status),
          acts);
        return li;
      })
    );
  }

  $("#btn-reveal-all").addEventListener("click", async () => {
    const box = $("#all-results");
    if (box.classList.contains("hidden")) {
      if (!(await ask({ title: "¿Ver todos los resultados?", body: "Vas a saber quién le regala a quién y se arruina tu sorpresa 🙈", ok: "Sí, mostrar" }))) return;
      box.replaceChildren(...state.people.map((p) => el("li", { textContent: `${p.name} → ${nameOf(state.pairs[p.id])}` })));
      box.classList.remove("hidden");
      $("#btn-reveal-all").textContent = "Ocultar resultados";
    } else {
      box.classList.add("hidden");
      $("#btn-reveal-all").textContent = "Ver todos los resultados";
    }
  });

  $("#btn-redraw").addEventListener("click", async () => {
    if (Object.keys(state.sent).length && !(await ask({ title: "¿Volver a sortear?", body: "Ya enviaste algunos links. Si volvés a sortear, esos links dejan de ser válidos y hay que mandarlos de nuevo.", ok: "Sortear de nuevo" }))) return;
    const pairs = draw(state.people, state.exclusions);
    if (!pairs) return toast("No se pudo sortear");
    state.pairs = pairs; state.sent = {}; save();
    renderResults(); confetti();
    toast("¡Nuevo sorteo hecho!");
  });

  /* ---------------- Revelación ---------------- */
  function fmtDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  }

  function startReveal(token) {
    let data;
    try { data = decode(token); } catch { show("home"); toast("Ese link no es válido"); return; }
    show("reveal");
    document.title = "Santa Secreto · " + data.g;
    $("#v-event").textContent = data.e;
    $("#v-giver").textContent = data.g;
    $("#v-receiver").textContent = data.r;
    $("#v-budget").textContent = data.b;
    $("#v-budget-wrap").classList.toggle("hidden", !data.b);
    $("#v-date").textContent = fmtDate(data.d);
    $("#v-date-wrap").classList.toggle("hidden", !data.d);
    $("#v-wish").textContent = data.w || "";
    $("#v-wish-wrap").classList.toggle("hidden", !data.w);
    $("#v-msg").textContent = data.m || "";

    const gift = $("#gift");
    gift.addEventListener("click", () => {
      gift.classList.add("open");
      vibrate([20, 60, 120]);
      $("#v-instr").classList.add("hidden");
      setTimeout(() => {
        gift.classList.add("hidden");
        $("#v-result").classList.remove("hidden");
        confetti();
      }, 450);
    }, { once: true });
  }

  /* ---------------- Diálogo propio (reemplaza confirm/prompt) ---------------- */
  function ask({ title, body, ok = "Aceptar", cancel = "Cancelar", selectable = false }) {
    return new Promise((resolve) => {
      const done = (v) => { wrap.remove(); resolve(v); };
      const okBtn = el("button", { className: "btn btn-primary", textContent: ok });
      okBtn.addEventListener("click", () => done(true));
      const acts = el("div", { className: "dlg-acts" });
      if (cancel) {
        const no = el("button", { className: "btn btn-ghost", textContent: cancel });
        no.addEventListener("click", () => done(false));
        acts.append(no);
      }
      acts.append(okBtn);
      const text = el("p", { className: "dlg-body" + (selectable ? " sel" : ""), textContent: body });
      const box = el("div", { className: "dlg card", role: "dialog" }, el("h3", { textContent: title }), text, acts);
      box.setAttribute("aria-modal", "true");
      const wrap = el("div", { className: "dlg-wrap" }, box);
      wrap.addEventListener("click", (e) => { if (e.target === wrap) done(false); });
      document.body.append(wrap);
      okBtn.focus();
    });
  }

  /* ---------------- Toast & confetti ---------------- */
  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const c = $("#confetti"), ctx = c.getContext("2d");
    const dpr = devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const colors = ["#b3263a", "#2f6b4f", "#e6b450", "#fbf4e6"];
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

  /* ---------------- Teclado en mobile ----------------
     Mientras se escribe, ocultamos la barra inferior fija para que no tape el campo. */
  const bar = document.querySelector(".bottom-bar");
  document.addEventListener("focusin", (e) => {
    if (e.target.matches("input, textarea")) bar.classList.add("hidden");
  });
  document.addEventListener("focusout", () => {
    setTimeout(() => { if (!document.activeElement.matches("input, textarea")) bar.classList.remove("hidden"); }, 50);
  });

  /* ---------------- Intro: la carta sobre la mesa ----------------
     El video queda en su primer cuadro hasta que se toca la carta. Al terminar,
     su último cuadro coincide con el fondo de la app (assets/carta.jpg), así que
     el fundido es invisible y la app "aparece escrita" sobre la carta. */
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
      video.muted = false; // el toque del usuario habilita el sonido
      video.play().catch(() => {
        video.muted = true;
        video.play().catch(finish);
      });
    }, { once: true });
    skip.addEventListener("click", finish);
    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);
  }

  // En el inicio, al desplazar, la carta se aclara para que el texto no pise el título.
  addEventListener("scroll", () => document.body.classList.toggle("scrolled", scrollY > 40), { passive: true });

  /* ---------------- Imágenes: respaldo si no cargan ---------------- */
  document.querySelectorAll("img").forEach((img) => {
    const fail = () => {
      if (img.dataset.fallback) img.replaceWith(el("span", { className: "img-fallback", textContent: img.dataset.fallback }));
      else img.style.visibility = "hidden";
    };
    if (img.complete && !img.naturalWidth && img.src) fail();
    else img.addEventListener("error", fail, { once: true });
  });

  // Gancho para el simulador (simulador.html): leer el estado y generar links.
  window.santaSecreto = {
    state: () => state,
    linkFor: (id) => (state.pairs && state.pairs[id] ? linkFor(id) : null),
  };

  /* ---------------- Arranque ---------------- */
  const m = location.hash.match(/^#s=([\w-]+)/);
  if (m) startReveal(m[1]);
  else show("home");
  runIntro();
})();
