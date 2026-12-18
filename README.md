# MI DISCO

**Tu disco duro en la nube, siempre contigo.**

Aplicación web completa de almacenamiento en la nube: sube, organiza, previsualiza, comparte y descarga tus archivos desde cualquier dispositivo. Incluye planes, pagos manuales por Yape/Plin y un panel de Super Admin.

---

## Lo que incluye

- **Página de inicio**: hero con eslogan, tipos de archivo admitidos, 4 planes, cómo funciona y contacto por WhatsApp.
- **Registro y login** con nombre, correo, contraseña y DNI opcional. Todo usuario nuevo empieza en el plan **DEMO de 20 GB**.
- **Recuperación de contraseña** por enlace.
- **Panel de usuario**: barra de espacio usado, subida con arrastrar y soltar, carpetas, renombrar, mover, papelera y restaurar, buscador, vista cuadrícula/lista, descarga, previsualización (fotos, PDF, videos y audio), enlaces para compartir y fecha/tamaño de cada archivo.
- **Pagos**: Yape o Plin al **951 729 840**, comprobante por WhatsApp. El plan queda **pendiente** hasta que el Super Admin lo apruebe.
- **Super Admin**: usuarios, planes, espacio extra, bloqueo/desbloqueo, eliminación, archivos por usuario, aprobación o rechazo de comprobantes y totales del sistema.
- **Seguridad**: contraseñas con `scrypt`, sesiones en cookie `HttpOnly`, aislamiento de archivos por usuario, cupo validado en cada subida y acceso de administración protegido por variable de entorno.

## Requisitos

- **Node.js 24 o superior** (probado con Node 26).
- No hace falta `npm install`: la app no usa dependencias externas.

## Cómo iniciar

Desde esta carpeta:

```bash
node server.js
```

En Windows también puedes hacer doble clic en **`iniciar.cmd`**.

Luego abre: **http://localhost:3000**

## Super Admin

- Panel: **http://localhost:3000/admin**
- Usuario: **45912331**
- Contraseña: se define en `.env` → `SUPER_ADMIN_PASSWORD` (nunca está escrita en el código ni se muestra en la página).

> Cambia la contraseña del `.env` antes de publicar la app.

## Configuración (`.env`)

| Variable | Descripción | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto del servidor | `3000` |
| `APP_URL` | URL pública de la app (para enlaces de recuperación) | `http://localhost:3000` |
| `SUPER_ADMIN_USERNAME` | Usuario del Super Admin | `45912331` |
| `SUPER_ADMIN_PASSWORD` | Contraseña del Super Admin | — |
| `SESSION_DAYS` | Duración de la sesión en días | `30` |
| `PAYMENT_NUMBER` | Número de Yape / Plin | `951729840` |
| `WHATSAPP_NUMBER` | Número de WhatsApp de contacto | `951729840` |
| `SHOW_RESET_LINK` | Muestra el enlace de recuperación en pantalla. En producción debe ser `false` | `false` |
| `DATA_DIR` | Ruta de la base de datos (útil para un disco persistente) | `./data` |
| `STORAGE_DIR` | Ruta de los archivos subidos (útil para un disco persistente) | `./storage` |
| `EMAIL_API_URL` | Endpoint del servicio de correo (compatible con Resend) | `https://api.resend.com/emails` |
| `EMAIL_API_KEY` | Clave del servicio de correo. Si falta, no se envían correos | — |
| `EMAIL_FROM` | Remitente verificado, ej. `MI DISCO <no-reply@tudominio.com>` | — |

## Planes

| Plan | Espacio | Precio |
| --- | --- | --- |
| DEMO GRATIS | 20 GB | Gratis |
| PREMIUM 100 GB | 100 GB | S/ 20 por año |
| PREMIUM 200 GB | 200 GB | S/ 40 por año |
| PREMIUM 500 GB | 500 GB | S/ 50 por año |

## Flujo de pago

1. El usuario elige un plan premium e inicia el pago.
2. Paga por **Yape o Plin** al número indicado y envía el comprobante por WhatsApp (también puede adjuntarlo desde el panel).
3. El pago queda como **pendiente**.
4. El Super Admin revisa el comprobante y lo **aprueba** (se activa el plan) o lo **rechaza**.

Solo se aceptan Yape o Plin. No hay tarjeta ni PayPal.

## Recuperación de contraseña

- Si configuras `EMAIL_API_KEY`, `EMAIL_FROM` (y opcionalmente `EMAIL_API_URL`), el enlace de restablecimiento se envía por correo.
- Si no hay servicio de correo y `SHOW_RESET_LINK=true`, el enlace se muestra en pantalla y en la consola (útil en local).
- En producción deja `SHOW_RESET_LINK=false`.

## Respaldos

```bash
node scripts/backup.js
```

Crea `backups/midisco-FECHA/` con una copia **consistente** de la base de datos (aunque el servidor esté corriendo) y de todos los archivos, y conserva los últimos 10 respaldos.

Para restaurar: detén el servidor, copia el `midisco.db` del respaldo a `data/`, copia la carpeta `storage/` del respaldo a la raíz del proyecto y vuelve a iniciar.

## Dónde se guardan los datos

- Base de datos: `data/midisco.db` (SQLite).
- Archivos de usuarios: `storage/files/<id-de-usuario>/`.
- Comprobantes de pago: `storage/receipts/<id-de-usuario>/`.

Para respaldar la app, copia `data/` y `storage/`. Ambos se crean automáticamente y están excluidos de git.

## Seguridad implementada

- Contraseñas con hash `scrypt` + salt (nunca en texto plano).
- Tokens de sesión aleatorios, guardados hasheados en la base de datos y enviados en cookie `HttpOnly`/`SameSite=Lax` (30 días, la sesión no se pierde al recargar).
- Cada archivo se valida contra el usuario dueño de la sesión; los enlaces compartidos usan tokens aleatorios.
- Cupo de almacenamiento validado en el servidor durante la subida: *“No tienes espacio suficiente, mejora tu plan”*.
- La contraseña del Super Admin vive solo en `.env` y se compara en tiempo constante.
- Límite de intentos en login/registro/recuperación, cabeceras de seguridad y CSP.
- Los archivos nunca se sirven con rutas controladas por el usuario (nombres internos UUID).

## Estructura del proyecto

```
server.js              Servidor HTTP y rutas de páginas
src/
  config.js            Configuración, planes y rutas de datos
  db.js                SQLite (node:sqlite), esquema y consultas
  auth.js              Hash de contraseñas, sesiones y protección de rutas
  http.js              Helpers HTTP, cookies y archivos estáticos
  api.js               API del usuario y enlaces públicos
  admin.js             API del Super Admin
  files.js             Almacenamiento en disco, tipos y descargas con Range
  multipart.js         Parser de subidas multipart/form-data
  mailer.js            Envío de correos (opcional) vía API HTTP
  util.js              Validaciones y DTOs
scripts/
  backup.js            Respaldo consistente de base de datos y archivos
public/
  index.html           Landing
  login.html, register.html, forgot.html, reset.html
  dashboard.html       Panel del usuario
  admin.html, admin-login.html
  share.html, 404.html
  css/styles.css       Diseño responsive (azul oscuro, azul claro, blanco)
  js/                  common.js, landing.js, auth.js, dashboard.js, admin.js, share.js
data/                  Base de datos SQLite (se crea sola)
storage/               Archivos y comprobantes (se crea solo)
.env                   Configuración (no compartir ni subir a git)
```

## Despliegue en producción

- Usa un servidor con **disco persistente** (VPS, Render con disco, Railway con volumen, etc.). No lo pongas en un hosting serverless con disco efímero o los archivos se perderían.
- Sirve la app detrás de **HTTPS** (reverse proxy como Caddy o Nginx).
- Configura `APP_URL` con tu dominio real.
- Cambia `SUPER_ADMIN_PASSWORD`.
- En producción mantén `SHOW_RESET_LINK=false`.
- Programa respaldos de `data/` y `storage/`.

### Despliegue en Render

Render da un dominio HTTPS automático, pero **el disco de las instancias es efímero** salvo que agregues un disco persistente. Sin disco, los usuarios y archivos se pierden en cada despliegue o reinicio.

1. En tu servicio de Render, agrega un **Disk** (por ejemplo, montado en `/var/data`).
2. En *Environment* configura:
   - `DATA_DIR=/var/data/data`
   - `STORAGE_DIR=/var/data/storage`
   - `APP_URL=https://mi-disco.onrender.com`
   - `SHOW_RESET_LINK=false`
   - `SUPER_ADMIN_PASSWORD` (tu clave elegida)
3. Despliega la versión actual del código (la que soporta `DATA_DIR` y `STORAGE_DIR`).
4. Ten en cuenta que el plan gratuito de Render “duerme” el servicio tras un rato sin uso: la primera visita puede tardar en cargar. Con disco persistente los datos sobreviven.
5. Los planes de 100/200/500 GB requieren un disco con esa capacidad real; el disco de Render se contrata aparte.
6. Puedes usar `https://tu-sitio/health` como *Health Check Path* en Render.

## Nota sobre Supabase / Firebase

La especificación mencionaba Supabase o Firebase. Esta versión se construyó con un backend propio autónomo (Node + SQLite + almacenamiento en disco) porque no había credenciales de un proyecto externo y así la app funciona de inmediato sin configuración. El almacenamiento, las cuentas y la persistencia son reales. Si más adelante quieres usar Supabase o Firebase, se puede adaptar la capa de datos con las credenciales de tu proyecto.
