# AGENTS.md — CitaMed v3 (Google Cloud Starter Tier)

## Arquitectura y Entorno

- **Proyecto Google Cloud**: `praxis-lane-ktpdm` (**No-cost Starter Tier**, sin cuenta de Cloud Billing).
- **Región canónica**: `us-east1` (Cloud Run y Firestore Enterprise `citamed-db`, `--free-tier-limited`).
- **Runtime**: Node.js 24 (`nodejs24`) en un único servicio Cloud Run (`citamed`) sirviendo `dist/` y `/api/*` en `0.0.0.0:${PORT:-8080}` (`127.0.0.1` en local).
- **Autenticación**: Firebase Auth (Google Sign-In) exclusivo para personal interno (**Médicos, Secretarias/Recepción, Admin Master**). **No existe pestaña `Mis citas`**: los pacientes reciben sus detalles y confirmaciones por **WhatsApp** (con enlace de 1 toque a Google Calendar) o **invitación de Google Calendar**.
- **Google Calendar**: OAuth 2.0 en el navegador con Google Identity Services (`VITE_GOOGLE_CLIENT_ID` en `.env`, caché solo en memoria, scope mínimo `calendar.events`, soporte `RRULE` para series recurrentes y modal de confirmación obligatorio).

## Modelo de Roles y Gobierno Autónomo

1. **Admin Master (`kevcordon5@gmail.com`)**: respaldo técnico / arranque inicial (acceso total).
2. **Médico Director (`role: 'medico'`, `canApproveClinicChanges: true`)**: aprueba nuevos doctores/especialidades y cambios globales sin depender del desarrollador.
3. **Médico (`role: 'medico'`, `specialtyIds: [...]`)**: aislado estrictamente a sus `specialtyIds`; edita notas compartidas, bloquea/desbloquea sus horarios, cierra su día por imprevisto y aprueba/rechaza secretarias de su propia agenda.
4. **Secretaria / Recepción (`role: 'recepcion'`, `specialtyIds: [...]`)**: aislada a sus médicos asignados (soporta múltiples secretarias por médico); agenda por llamada/WhatsApp/presencial con autocompletado (sin duplicar datos), edita notas compartidas y **propone** cambios críticos vía `/api/team/requests`.
5. **Vista pública (sin login)**: directorio de doctores + disponibilidad sin PII (`Libre / Ocupado / Bloqueado`) y solicitud en línea (`POST /api/public/appointments` con rate-limit 5/hora/IP).

## Reglas de Empaquetado `--no-build`

- Sin `Dockerfile` ni Cloud Build. `.gcloudignore` conserva `node_modules/` (producción) y `dist/`, anclando `/src/` a la raíz.
- Flujo: `bun install` → `npm run build` → `rm -rf node_modules bun.lock && npm install --omit=dev --no-audit --no-fund` → `gcloud alpha run deploy citamed --source . --no-build --base-image=nodejs24 --run-upload --region=us-east1 --max=1 --no-cpu-boost --allow-unauthenticated --labels=managed-by=antigravity --quiet`.

## Seguridad Firestore (`citamed-db`)

- `clinicSettings/default`: lectura puntual pública (solo contacto/WhatsApp del consultorio, cero PII); escritura vía `/api/admin/settings`.
- `specialties/{specialtyId}`: lectura pública; escritura vía Admin SDK (o `isAdmin()`).
- `slotAvailability/{slotId}`: lectura pública acotada; escritura exclusiva en transacciones de `server.js`.
- `staff/{email}`: lectura propia, médico sobre su equipo o admin; escritura exclusiva en `server.js`.
- `accessRequests/{requestId}`: lectura para solicitante, médico afectado, director o admin; escritura exclusiva en `server.js`.
- `appointments/{appointmentId}`: lectura **exclusivamente** para `isAdmin()` o personal activo cuya `specialtyIds` incluya `resource.data.specialtyId`; escritura exclusiva en `server.js`.

## Estándar Obligatorio de QA Antes de Entregar

- **Ningún cambio está listo solo porque compila**: antes de reportar terminado o hacer push, revisar casos borde y modo fallo como un QA adversarial:
  1. **Backend / transacciones**: validar entradas numéricas (`Number.isFinite`, sin `NaN`), correos (`EMAIL_RE`), fechas pasadas (`America/Guatemala`), rutas `/api/*` inexistentes (`404` JSON), decisiones estrictas, y que toda operación de lectura-y-escritura crítica corra dentro de `db.runTransaction(...)` sin condiciones de carrera ni sobreescrituras de roles/especialidades.
  2. **Estados acoplados e invariantes**: verificar efectos colaterales entre módulos (ej. mover/cancelar citas de un día cerrado por emergencia NO debe reabrir el bloque; mover 1 sesión de una serie recurrente NO debe sobrescribir el evento maestro `RRULE` en Google Calendar).
  3. **Frontend / resiliencia / móvil**: probar estados vacíos, carga y error (cuando Firestore o la API fallan), íconos coherentes con el tipo de alerta, `aria-label` en controles sin `<label>`, dependencias correctas en `useEffect`, y layout responsive (`1280×800` y `390×844` sin recortes ni íconos aplastados).
  4. **Pruebas en vivo antes de cerrar**: ejecutar smoke tests HTTP (`curl`) contra `/api/health`, rutas protegidas (`401`), `/api/nonexistent` (`404` JSON) y validaciones clave (`400`), además de verificar la UI en navegador cuando sea accesible.

