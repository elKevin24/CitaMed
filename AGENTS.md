# AGENTS.md — CitaMed (Google Cloud Starter Tier)

## Arquitectura y Entorno

- **Proyecto Google Cloud**: `praxis-lane-ktpdm` (**No-cost Starter Tier**, sin cuenta de Cloud Billing).
- **Región canónica**: `us-east1` (Cloud Run y Firestore Enterprise en la misma región).
- **Base de datos**: Cloud Firestore Enterprise (`citamed-db`, `--free-tier-limited`).
- **Autenticación**: Firebase Authentication (Google Sign-In únicamente). Administrador inicial del consultorio: `kevcordon5@gmail.com`.
- **Runtime**: Node.js 24 (`nodejs24`) en un único servicio Cloud Run (`citamed`) que sirve el frontend compilado (`dist/`) y la API REST (`/api/*`) escuchando en `0.0.0.0:${PORT:-8080}` en Cloud Run (`127.0.0.1:${PORT:-8080}` en local).

## Reglas de Empaquetado `--no-build` (Starter Tier)

- **No agregar `Dockerfile` ni ejecutar Cloud Build**.
- `.gcloudignore` **debe mantener** `node_modules/` (dependencias de producción) y `dist/` (frontend compilado), excluyendo `.git/`, `.env*`, cachés y fuentes de desarrollo ancladas a la raíz (`/src/`, `*.map`, `*.d.ts`, `*.tsbuildinfo`) sin excluir subdirectorios `src/` dentro de `node_modules/`.
- Flujo de empaquetado antes de desplegar:
  1. `bun install` (o `npm install`)
  2. `npm run build` (compila `dist/` y valida tipos con `tsc --noEmit`)
  3. Podar `devDependencies` (`npm prune --omit=dev`) para que `node_modules/` contenga solo `express` y `firebase-admin`, minimizando tamaño y *cold starts*.
- Flags obligatorios de despliegue en Starter Tier:
  `--source . --no-build --base-image=nodejs24 --run-upload --region=us-east1 --max=1 --no-cpu-boost --allow-unauthenticated --labels=managed-by=antigravity --quiet`

## Modelo de Datos Firestore y Seguridad

Esquema documentado en `firebase-blueprint.json` y reglas en `firestore.rules`:

1. `specialties/{specialtyId}`:
   - Catálogo público de especialidades médicas, médico titular y horario.
   - Lectura pública; escritura restringida al administrador (`kevcordon5@gmail.com`) o inicialización en backend.
2. `slotAvailability/{slotId}` (`{specialtyId}_{YYYY-MM-DD}_{HHMM}`):
   - Estado público de bloques ocupados (`booked`) o bloqueados por administración (`blocked`) **sin ningún dato personal (PII)**.
   - Lectura pública acotada por fecha (`limit`); escritura deshabilitada desde el cliente (`allow write: if false;`), gestionada únicamente mediante transacciones atómicas en `server.js` con `firebase-admin/firestore`.
3. `appointments/{appointmentId}`:
   - Reservas médicas privadas con datos del paciente (`ownerId`, `patientName`, `patientEmail`, `patientPhone`, `reason`, `status`, `adminNotes`).
   - Lectura estrictamente limitada al paciente propietario (`resource.data.ownerId == request.auth.uid`) o al administrador verificado (`kevcordon5@gmail.com`).
   - Escritura deshabilitada desde el cliente (`allow write: if false;`); todas las altas, cancelaciones y cambios de estado pasan por `/api/*` verificando el token de Firebase con `adminAuth.verifyIdToken(...)` y actualizando `appointments` + `slotAvailability` dentro de una misma transacción Firestore para evitar reservas duplicadas.

## Reglas de Cuota Starter Tier

- Todas las consultas de Firestore en cliente y servidor deben estar acotadas con `limit(...)` y filtrar por `date` u `ownerId`.
- Evitar listeners redundantes o sondeos en bucle; desconectar `onSnapshot` al cerrar sesión o cambiar de vista.
- Nunca usar reglas abiertas en `appointments` ni ejecutar `gcloud services enable` en Starter Tier.
