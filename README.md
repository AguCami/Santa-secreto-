# 🎅 Santa Secreto

Web app para organizar el **amigo invisible / Santa Secreto** con familia y amigos.

- Cargá el nombre del sorteo, presupuesto, fecha y un mensaje para todos.
- Sumá participantes (podés pegar varios separados por coma) y, si querés, ideas de regalo para cada uno.
- Definí **exclusiones** (por ejemplo, parejas que no deberían tocarse entre sí).
- Sorteá: cada persona recibe un **link secreto** (copiar, WhatsApp o compartir) que muestra solo a quién le regala.
  El organizador no ve los resultados salvo que los pida explícitamente.

Diseñada **100% para el celular** (mobile-first): botones grandes al alcance del pulgar, hoja de compartir nativa,
barra fija para sortear, vibración al abrir el regalo, respeta el notch y se puede instalar en la pantalla de inicio.

Es 100% estática: HTML + CSS + JS, sin backend ni cuentas. El estado del organizador se guarda en `localStorage`
y cada resultado viaja codificado en el hash del link (`#s=...`).

## Intro

Al abrir la app aparece una carta navideña sobre la mesa (`assets/intro.mp4`). Al tocarla, el sobre se abre,
sale la carta y ocupa toda la pantalla; su último cuadro (`assets/carta.jpg`) es el fondo de toda la app, así que
el Santa Secreto entero se desarrolla sobre esa carta. Se puede saltear y se muestra una vez por sesión.

## Diseño

Las ilustraciones (portada, regalo, duende, gorro del sorteo y fondo) fueron generadas con **Higgsfield**
(GPT Image 2.6) en estilo gouache navideño, y se cargan desde el CDN de Higgsfield.

## Simulador

`simulador.html` muestra la app real dentro de un celular, con botones para volver a ver el intro,
cargar un sorteo de ejemplo y abrir el link de cualquier participante.

## Usarla

Abrí `index.html` en el navegador, o publicala gratis en GitHub Pages
(Settings → Pages → Deploy from branch) para poder mandar los links a todos.
