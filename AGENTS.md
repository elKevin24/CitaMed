# AGENTS.md — CitaMed (Google Cloud Starter Tier)

## Arquitectura y Entorno

- **Proyecto Google Cloud**: `praxis-lane-ktpdm` (**No-cost Starter Tier**, sin cuenta de Cloud Billing).
- **Región canónica**: `us-east1` (Cloud Run y Firestore Enterprise en la misma región).
- **Base de datos**: Cloud Firestore Enterprise (`citamed-db`, `--free-tier-limited`).
- **Autenticación**: Firebase Authentication (Google Sign-In). Administrador principal: `kevcordon5@gmail.com`. Personal de recepción/secretarias autorizado dinámicamente mediante la colección `staff/{email}`.
- **Integración Google Calendar**: Google Calendar API (`calendar-json.googleapis.com`) mediante OAuth 2.0 en el navegador con Google Identity Services (`VITE_GOOGLE_CLIENT_ID` en `.env`, caché de token solo en memoria, permiso mínimo `calendar.events` y modal de confirmación obligatorio antes de crear/actualizar/eliminar eventos).
- **Runtime**: Node.js 24 (`nodejs24`) en un único servicio Cloud Run (`citamed`) que sirve el frontend compilado (`dist/`) y la API REST (`/api/*`) escuchando en `0.0.0.0:${PORT:-8080}` en Cloud Run (`127.0.0.1:${PORT:-8080}` en local).

## Reglas de Empaquetado `--no-build` (Starter Tier)

- **No agregar `Dockerfile` ni ejecutar Cloud Build**.
- `.gcloudignore` **debe mantener** `node_modules/` (dependencias de producción) y `dist/` (frontend compilado), excluyendo `.git/`, `.env*`, cachés y fuentes de desarrollo ancladas a la raíz (`/src/`, `*.map`, `*.d.ts`, `*.tsbuildinfo`) sin excluir subdirectorios `src/` dentro de `node_modules/`.
- Si se actualiza `VITE_GOOGLE_CLIENT_ID` en `.env`, siempre volver a ejecutar `npm run build` antes de desplegar con `--no-build`.
- Flujo de empaquetado antes de desplegar:
  1. `bun install` (o `npm install`)
  2. `npm run build` (compila `dist/` y valida tipos con `tsc --noEmit`)
  3. Instalar solo dependencias de producción (`rm -rf node_modules && npm install --omit=dev --no-audit --no-fund`) para que `node_modules/` contenga solo `express` y `firebase-admin`.
- Flags obligatorios de despliegue en Starter Tier:
  `--source . --no-build --base-image=nodejs24 --run-upload --region=us-east1 --max=1 --no-cpu-boost --allow-unauthenticated --labels=managed-by=antigravity --quiet`

## Modelo de Datos Firestore y Seguridad

Esquema documentado en `firebase-blueprint.json` y reglas en `firestore.rules`:

1. `specialties/{specialtyId}`:
   - Catálogo público de especialidades médicas, médico titular y horario.
   - Lectura pública; escritura restringida al administrador principal (`kevcordon5@gmail.com`).
2. `staff/{email}`:
   - Correos autorizados como recepción/secretarias (`role: 'recepcion'`, `active: true`), gestionados únicamente por `kevcordon5@gmail.com` vía `/api/admin/staff`.
   - Lectura restringida al propio integrante o al administrador; escritura cliente deshabilitada (`allow create, update, delete: if false;`).
3. `slotAvailability/{slotId}` (`{specialtyId}_{YYYY-MM-DD}_{HHMM}`):
   - Estado público de bloques ocupados (`booked`) o bloqueados por administración (`blocked`) **sin ningún dato personal (PII)**.
   - Lectura pública acotada por fecha o semana (`limit`); escritura cliente deshabilitada (`allow create, update, delete: if false;`), gestionada únicamente mediante transacciones atómicas en `server.js`.
4. `appointments/{appointmentId}`:
   - Reservas médicas privadas con soporte de reagendamiento atómico (`PATCH /api/appointments/:id/reschedule`), series recurrentes (`semanal`, `quincenal`, `mensual` con `seriesId`), citas agendadas por recepción en nombre del paciente y vínculo opcional a Google Calendar (`googleCalendarEventId`).
   - Lectura estrictamente limitada al paciente propietario (`ownerId == request.auth.uid` o `patientEmail == request.auth.token.email.lower()` con `email_verified == true`), personal activo de recepción (`staff/{email}`), o administrador verificado (`kevcordon5@gmail.com`).
   - Escritura cliente deshabilitada (`allow create, update, delete: if false;`); todas las altas, reagendamientos (incluyendo Drag & Drop), cancelaciones y cambios de estado pasan por `/api/*` con `adminAuth.verifyIdToken(...)` y transacciones Firestore.

## Reglas de Cuota Starter Tier

- Todas las consultas de Firestore en cliente y servidor deben estar acotadas con `limit(...)` y filtrar por `date`, rango semanal, `patientEmail` u `ownerId`.
- Desconectar `onSnapshot` al cerrar sesión o cambiar de vista; limpiar tokens GSI de memoria al cerrar sesión o ante `401`.
- Nunca usar reglas abiertas en `appointments` o `staff`, ni ejecutar `gcloud services enable` en Starter Tier.
