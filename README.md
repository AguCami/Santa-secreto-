# Santa Secreto

Web app para organizar el **amigo invisible / Santa Secreto** con familia y amigos, pensada 100% para el celular.

- Quien organiza carga el evento (presupuesto, fecha, mensaje) y a cada participante con **nombre y mail**.
- Puede definir **exclusiones** (por ejemplo, parejas que no deberían tocarse entre sí).
- Al sortear, avisa a todos por **mail, WhatsApp o link**.
- Cada persona **entra con su mail** (Google o mail y contraseña) desde su celular y, en su sesión,
  la app le muestra **solo a quién le tiene que regalar**, con la lista de deseos de esa persona.
- Cada uno puede escribir su propia lista de deseos para su Santa secreto.
- **Chat anónimo estilo WhatsApp** debajo del resultado: cada uno charla con la persona a la que le regala
  y con su propio Santa, sin saber quién es quién. Escriba lo que escriba, el Santa siempre habla con
  frases típicas de Papá Noel (solo se guarda el número de la frase, así que nunca viaja el texto real).
- Quien organiza ve quién ya entró a mirar su resultado, sin ver los resultados (salvo que los pida).
- Después del intro se entra directo a **iniciar sesión o crear cuenta**. Con **«Recordarme en este celular»**
  la sesión queda guardada, y se puede activar **entrar con huella** (o cara / PIN del celular, vía WebAuthn):
  al abrir la app pide la huella en lugar de la contraseña. La huella nunca sale del teléfono.

## Cómo funciona

App estática (HTML + CSS + JS, sin compilar) con dos modos:

- **Firebase** (para jugar de verdad): cuentas con Firebase Authentication y datos en Firestore.
  Las reglas de [`firestore.rules`](firestore.rules) hacen que cada persona lea solo su propia asignación.
  Configuración paso a paso en **[FIREBASE.md](FIREBASE.md)**.
- **Demostración**: si `firebase-config.js` está en `null` (o la dirección tiene `?demo`), todo se guarda
  en el navegador. Sirve para probar y para el simulador.

| Archivo | Qué es |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | La app (pantallas, sorteo, rutas) |
| `backend-firebase.js` | Conexión a Firebase |
| `backend-demo.js` | Versión local para el modo demostración |
| `firebase-config.js` | Donde se pega la configuración de tu proyecto Firebase |
| `firestore.rules` | Reglas de seguridad de la base de datos |
| `simulador.html` | La app dentro de un celular, para probar entrando como distintas personas |

## Intro

Al abrir la app aparece una carta navideña sobre la mesa (`assets/intro.mp4`). Al tocarla, el sobre se abre,
sale la carta y ocupa toda la pantalla; su último cuadro (`assets/carta.jpg`) es el fondo de toda la app.
Se puede saltear y se muestra una vez por sesión.

## Diseño

Todas las ilustraciones (regalo, duendes, sobre, llave, guante, estrellas, sello, etc.) fueron generadas con
**Higgsfield** (GPT Image 2.6) en estilo gouache navideño y están en `assets/` en formato WebP.
La app no usa emojis.

## Simulador

`simulador.html` muestra la app real dentro de un celular en modo demostración: carga un sorteo de
ejemplo y permite **entrar como cada participante** para ver que cada uno solo ve su resultado.

## Publicarla

1. Seguí [FIREBASE.md](FIREBASE.md) y pegá tu configuración en `firebase-config.js`.
2. Publicala gratis en GitHub Pages (*Settings → Pages → Deploy from a branch*).
3. Agregá el dominio de GitHub Pages en Firebase (*Authentication → Settings → Dominios autorizados*).
