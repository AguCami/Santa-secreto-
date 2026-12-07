# Conectar Santa Secreto a Firebase

Con Firebase, cada persona entra con **su propio mail** desde su celular y la app le muestra
**solo a quién le tiene que regalar**. Nadie más puede ver ese resultado: ni los otros
participantes ni la persona que organiza (salvo que toque «Ver todos los resultados»).

Mientras `firebase-config.js` tenga `null`, la app funciona en **modo demostración**:
todo queda guardado en ese navegador y sirve para probar, no para jugar de verdad.

El plan gratuito de Firebase (**Spark**) alcanza de sobra para una familia o un grupo de amigos.

---

## 1. Crear el proyecto

1. Entrá a <https://console.firebase.google.com> con tu cuenta de Google.
2. **Agregar proyecto**, ponele un nombre (por ejemplo `santa-secreto`).
3. Google Analytics no hace falta: lo podés desactivar.

## 2. Activar el inicio de sesión

En el menú: **Compilación → Authentication → Comenzar → Sign-in method**.

- **Google**: activalo y elegí tu mail como correo de asistencia. Es la forma más cómoda
  para quien tiene Gmail.
- **Correo electrónico/contraseña**: activalo (solo la primera opción; *no* hace falta
  «Vínculo de correo electrónico»). Es para quien no usa Google.

Al crear cuenta con mail y contraseña, Firebase manda un mail para **confirmar la dirección**.
Hasta que no la confirman, no pueden ver el sorteo. Así nadie puede hacerse pasar por otro mail.

> Opcional: en **Authentication → Templates** podés cambiar el idioma de los mails a español
> y el nombre que aparece como remitente.

## 3. Crear la base de datos

**Compilación → Firestore Database → Crear base de datos**.

- Ubicación: la más cercana (por ejemplo `southamerica-east1`, São Paulo).
- Modo: **producción**.

## 4. Pegar las reglas de seguridad

En Firestore, pestaña **Reglas**: borrá lo que haya, pegá **todo** el contenido del archivo
[`firestore.rules`](firestore.rules) de este repo y tocá **Publicar**.

Estas reglas son las que garantizan el secreto:

- Cada persona lee **solo su propia asignación** (a quién le regala).
- Solo quien organiza puede ver todas, volver a sortear o borrar el sorteo.
- Cada participante solo puede editar su lista de deseos.
- Hace falta tener el mail confirmado.

## 5. Conectar la app

1. En la consola: ⚙️ **Configuración del proyecto → General → Tus apps → `</>` (Web)**.
2. Ponele un apodo (`santa-secreto-web`). *No* hace falta Firebase Hosting.
3. Copiá el objeto `firebaseConfig` que te muestra y pegalo en
   [`firebase-config.js`](firebase-config.js) en lugar de `null`:

```js
window.FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "santa-secreto-xxxx.firebaseapp.com",
  projectId: "santa-secreto-xxxx",
  storageBucket: "santa-secreto-xxxx.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abc123",
};
```

Estos datos **no son secretos**: pueden estar en el repo público. La seguridad la dan las reglas del paso 4.

## 6. Publicar la app y autorizar el dominio

1. Publicala, por ejemplo en **GitHub Pages**: en el repo, *Settings → Pages → Deploy from a branch*
   y elegí la rama. Te queda una dirección del tipo `https://tu-usuario.github.io/Santa-secreto-/`.
2. En Firebase: **Authentication → Settings → Dominios autorizados → Agregar dominio** y poné
   `tu-usuario.github.io` (sin `https://` ni la ruta). Sin esto, el botón de Google no funciona.

## 7. Jugar

1. Entrá a la app, creá tu cuenta y tocá **Organizar un sorteo**.
2. Cargá a cada participante con **nombre y mail** (el mismo mail con el que va a entrar,
   por ejemplo su Gmail) y, si querés, exclusiones.
3. Tocá **Sortear**. Después usá **Mandar mail a todos**, **WhatsApp** o **Copiar link**
   para avisarles.
4. Cada persona abre el link, entra con su mail y toca el regalo para ver a quién le regala.
   También puede dejar su lista de deseos para su Santa secreto.
5. En tu panel ves quién ya entró a ver su resultado.

---

## Recordarme y huella

- **Recordarme en este celular** (activado por defecto) guarda la sesión aunque se cierre el navegador.
  Si se desmarca, la sesión dura solo mientras la pestaña esté abierta.
- Con la sesión recordada, la app ofrece **entrar con huella**. Usa el lector del propio celular (WebAuthn):
  no hay que configurar nada en Firebase, y la huella nunca se envía a ningún lado. Funciona en sitios con
  `https://` (GitHub Pages lo es) en Android con Chrome y en iPhone con Safari.
- Se puede desactivar desde el inicio con «Desactivar huella».

## Límites del plan gratuito

- **Firestore**: 50.000 lecturas y 20.000 escrituras por día. Un sorteo de 20 personas usa unas pocas cientos.
- **Mails de confirmación**: Firebase los manda gratis, pero con un límite diario de envíos en el plan Spark.
  Por eso conviene entrar con Google cuando se puede (no manda ningún mail).
  Se descartó el inicio de sesión «con link por mail» porque en el plan gratis solo permite 5 mails por día.

## Problemas comunes

| Qué pasa | Qué hacer |
| --- | --- |
| «No estás en este sorteo» | La persona entró con un mail distinto al que cargó quien organiza. Que salga y entre con el otro, o que quien organiza borre y arme el sorteo con el mail correcto. |
| El botón de Google no hace nada o da error de dominio | Falta el paso 6.2 (dominio autorizado). |
| Nunca llega el mail de confirmación | Revisar spam / Promociones. En la pantalla «Confirmá tu mail» se puede reenviar. |
| La app dice «Modo demostración» | `firebase-config.js` sigue en `null` o se abrió con `?demo` en la dirección. |
