# Reemplazar archivos en Render · MI DISCO

Este paquete contiene el código actualizado y listo para subir. **No incluye** `.env`, `data/`, `storage/` ni `backups/` (nunca los subas a producción).

## 1. Sube los archivos

Usa el ZIP **`MI-DISCO-codigo-actualizado.zip`** (en la carpeta del proyecto).

- **Si Render despliega desde GitHub**: reemplaza en tu repositorio todo el contenido del ZIP (mismos nombres y carpetas), haz commit y push. Render desplegará solo.
- **Si subes manualmente**: sube el contenido del ZIP reemplazando los archivos existentes.

No borres ni reemplaces la configuración de entorno de Render: `.env` no se sube, las variables se configuran en el panel.

## 2. Variables de entorno en Render

En *Environment* de tu servicio:

| Variable | Valor |
| --- | --- |
| `APP_URL` | `https://mi-disco.onrender.com` |
| `SHOW_RESET_LINK` | `false` |
| `DATA_DIR` | `/var/data/data` |
| `STORAGE_DIR` | `/var/data/storage` |
| `SUPER_ADMIN_USERNAME` | `45912331` (opcional) |
| `SUPER_ADMIN_PASSWORD` | Tu contraseña elegida para el Super Admin |
| `SESSION_DAYS` | `30` (opcional) |
| `PAYMENT_NUMBER` | `951729840` |
| `WHATSAPP_NUMBER` | `951729840` |
| `EMAIL_API_KEY` | *(opcional)* clave de tu servicio de correo |
| `EMAIL_FROM` | *(opcional)* ej. `MI DISCO <no-reply@tudominio.com>` |

> Si no configuras correo, la recuperación de contraseña no enviará nada. Mantén `SHOW_RESET_LINK=false` por seguridad.

## 3. Disco persistente (obligatorio)

En Render: **Disk → Add Disk**

- Nombre: `midisco-data`
- Mount path: `/var/data`
- Tamaño: según tus planes (10 GB, 50 GB, ...)

Sin disco, la base de datos y los archivos se pierden en cada reinicio o despliegue.

## 4. Después del despliegue

1. Abre `https://mi-disco.onrender.com/health` → debe responder `{"ok":true}`.
2. Entra a `https://mi-disco.onrender.com/admin/login` con usuario `45912331` y tu contraseña.
3. Crea una cuenta de prueba, sube un archivo y verifica que sigue ahí después de recargar.
4. (Recomendado) Ejecuta un respaldo: `node scripts/backup.js`.

## 5. Respaldo

```bash
node scripts/backup.js
```

Guarda la base de datos y los archivos en `backups/` y conserva los últimos 10.
