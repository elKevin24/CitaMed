# Plan Maestro — CitaMed v3 y Hoja de Ruta v4 (Clínica Completa)

## Goal Description

Consolidar **CitaMed** en dos fases ordenadas para no mezclar riesgo ni retrasar el despliegue del calendario operativo:

- **Fase 1 — CitaMed v3 (incluido para construir ahora):**
  1. Eliminar la pestaña `Mis citas` (`PatientAppointments.tsx`): los pacientes reciben toda la información por **WhatsApp** (con enlace de 1 toque a Google Calendar) o **correo / invitación de Google Calendar**.
  2. Vista pública sin login con **Directorio de Doctores / Especialidades**, bloques **Libre / Ocupado / Bloqueado** (cero PII) y solicitud en línea (aparta el bloque como `Ocupado` / `pendiente`) + WhatsApp + llamada.
  3. **Gobierno autónomo sin depender del desarrollador (`kevcordon5@gmail.com`)**: Médico Director (`canApproveClinicChanges`) aprueba nuevos doctores/cambios globales; cada Médico (`medico`) aprueba/rechaza altas o bajas de secretarias de su propia agenda; Secretarias (`recepcion`) operan sus médicos asignados y proponen cambios críticos (`accessRequests`).
  4. **Cerrar día por imprevisto / emergencia** (nuevo): en 1 transacción bloquea el día, marca citas como *Por reprogramar* (o *Canceladas*) y abre la lista de afectados con **WhatsApp** y **Google Calendar** en 1 clic.
  5. **Notas compartidas con trazabilidad**: un solo campo compartido entre el doctor y sus secretarias asignadas (`notesUpdatedBy`, `notesUpdatedAt`).
  6. **Autocompletado de pacientes sin duplicar datos** (consulta sobre `/appointments` filtrada por `specialtyIds`), **enlace de Google Calendar en WhatsApp**, **invitación automática al correo del doctor** y **series recurrentes (`RRULE`)**.
- **Fase 2 — CitaMed v4 (diseño recomendado, ver sección abajo):**
  - Seguimiento médico, control de exámenes realizados, medicamentos recetados e **inventario interno con kardex y alertas de vencimiento/stock bajo**.

> [!CAUTION]
> **Consideración importante de privacidad / Starter Tier para Fase 2 (expediente clínico):**
> Los Términos de Servicio de **Google Cloud Starter Tier** prohíben almacenar datos médicos altamente sensibles regulados (por ejemplo, historiales clínicos regulados por HIPAA sin un acuerdo BAA). Mientras CitaMed opere en Starter Tier (\$0), se recomienda mantener datos ligeros de agenda/seguimiento de prueba o MVP. Para historiales clínicos reales en producción, conviene planificar el salto a un proyecto estándar de Google Cloud (con facturación, auditoría y cumplimiento aplicable a salud en Guatemala).

---

## Arquitectura Fase 1 — CitaMed v3 (Roles, Aislamiento y Aprobaciones)

```mermaid
flowchart TB
  Dev["Admin Master / Desarrollador\n(kevcordon5@gmail.com)\nSolo arranque inicial / soporte"] -.->|"Configuración inicial"| Clinic["Consultorio CitaMed"]
  Dir["Médico Director\n(canApproveClinicChanges: true)"] -->|"Aprueba nuevos doctores\ny cambios globales"| Clinic

  subgraph PracticeA["Práctica: Medicina General (Dr. Kevin)"]
    DocA["Dr. Kevin\n(medico)\n[medicina-general]"]
    SecA1["Secretaria Ana\n(recepcion)\n[medicina-general, pediatria]"]
    SecA2["Secretaria Rosa\n(recepcion)\n[medicina-general]"]
  end

  subgraph PracticeB["Práctica: Pediatría (Dra. Sofía)"]
    DocB["Dra. Sofía\n(medico)\n[pediatria]"]
  end

  SecA1 -->|"Propone cambio crítico\n(alta/baja secretaria o doctor)"| Req["Solicitud de Equipo\n(accessRequests)"]
  Req -->|"Aprobación informada (1 clic)\n+ botón aviso WhatsApp"| DocA
  DocA -->|"Si quita a SecA1, solo se\ndesvincula de Medicina General"| SecA1
  SecA1 -->|"Opera ambos doctores\n(citas + notas)"| DocB
  DocB -->|"Aislado: solo ve Pediatría"| DocB
```

### Matriz de Permisos (Fase 1 — CitaMed v3)

| Acción | Público (sin login) | Secretaria (`recepcion`) | Médico (`medico`) | Director / Admin |
|---|---|---|---|---|
| Ver directorio de doctores y bloques libres/ocupados | ✅ (sin PII) | ✅ (sus médicos) | ✅ (su agenda) | ✅ (todo) |
| Solicitar cita en línea / WhatsApp / llamada | ✅ (`pendiente`, aparta bloque) | ✅ (`confirmada`, correo opcional) | ✅ (`confirmada`) | ✅ |
| Autocompletado de pacientes (sin duplicar datos) | ❌ | ✅ (solo sus médicos) | ✅ (su agenda) | ✅ |
| Notas compartidas (con autor y fecha/hora) | ❌ | ✅ (sus médicos) | ✅ (su agenda) | ✅ |
| Drag & Drop, reagendar, confirmar, cancelar | ❌ | ✅ (sus médicos) | ✅ (su agenda) | ✅ |
| Bloquear horarios y **Cerrar día por imprevisto** | ❌ | ✅ (sus médicos) | ✅ (su agenda) | ✅ |
| Editar horario/duración de especialidad (solo hacia adelante) | ❌ | ❌ | ✅ (su agenda) | ✅ |
| **Proponer** alta/baja de secretaria o nuevo doctor | ❌ | ✅ (`accessRequest`) | ✅ | ✅ |
| **Aprobar** alta/baja de secretaria de su agenda | ❌ | ❌ | ✅ (solo su práctica) | ✅ |
| **Aprobar** nuevos doctores o cambios globales | ❌ | ❌ | Solo si es Director | ✅ |

---

## Proposed Changes (Fase 1 — CitaMed v3)

### 1. Datos y Reglas de Seguridad

#### [MODIFY] [firebase-blueprint.json](file:///home/antigravity/elKevin24/CitaMed/firebase-blueprint.json)
- `StaffMember` (`/staff/{email}`): `role: 'recepcion' | 'medico'`, `specialtyIds: string[]`, `canApproveClinicChanges: boolean`, `active: boolean`.
- `Appointment`: agregar `needsReschedule: boolean`, `closureReason: string`, `notesUpdatedBy: string`, `notesUpdatedAt: string`.
- `AccessRequest` (`/accessRequests/{requestId}`): `type`, `status`, `requestedByEmail`, `requestedByName`, `requestedByRole`, `targetEmail`, `targetName`, `targetRole`, `targetSpecialtyIds`, `specialtyPayload`, `reason`, `reviewedByEmail`, `reviewedAt`, `createdAt`.

#### [MODIFY] [firestore.rules](file:///home/antigravity/elKevin24/CitaMed/firestore.rules)
- `hasStaffAccessToSpecialty(specialtyId)`: verifica `email_verified == true`, `exists(staff/{email})`, `active == true`, `role in ['recepcion', 'medico']` y `specialtyId in data.specialtyIds`.
- `/appointments/{id}`: lectura **solo** `isAdmin() || hasStaffAccessToSpecialty(resource.data.specialtyId)`. (Se elimina lectura por paciente).
- `/accessRequests/{id}`: lectura para `isAdmin()`, solicitante, director (`canApproveClinicChanges == true`) o médico cuya especialidad intersecte `targetSpecialtyIds`. Escrituras cliente bloqueadas.
- `/staff/{email}`: lectura propia, `isAdmin()`, o médico sobre su propio equipo. Escrituras cliente bloqueadas.
- Proceso obligatorio: `firestore-rules-author` → auditoría independiente (**score >= 4/5**) → despliegue en `citamed-db`.

### 2. Backend API (`server.js`)

#### [MODIFY] [server.js](file:///home/antigravity/elKevin24/CitaMed/server.js)
- `requireAuth` resuelve `{ role, specialtyIds, canApproveClinicChanges, isAdmin, isStaff }` desde `staff/{email}`.
- `canAccessSpecialty(user, specialtyId)` protege todos los endpoints de citas, notas, bloqueos y calendario.
- **`POST /api/public/appointments`**: solicitud pública sin login, `status: 'pendiente'`, aparta bloque en `slotAvailability`, validación estricta + rate-limit por IP (5/hora).
- **`POST /api/admin/close-day`**: **Cerrar día por imprevisto** en transacción atómica (bloquea los espacios libres del día/rango con etiqueta pública discreta; marca citas existentes con `needsReschedule: true` o `cancelada` según elección; devuelve lista de pacientes afectados para notificar por WhatsApp/Calendar).
- **`PATCH /api/admin/appointments/:id`**: guarda `notesUpdatedBy` y `notesUpdatedAt` automáticamente en cada edición de notas.
- **`GET /api/admin/patients?q=...`**: autocompletado sin duplicación sobre `/appointments`, acotado estrictamente a `req.user.specialtyIds` (`limit(25)`).
- **`GET/POST /api/team/requests`**, **`POST /api/team/requests/:id/decision`**: flujo completo de solicitudes y aprobaciones informadas (si se desvincula a una secretaria de 1 de 2 doctores, **solo se remueve ese `specialtyId`**, dejándola activa en el otro).
- **`POST/PATCH /api/admin/specialties`**: crear/editar horario y duración (aplica solo hacia adelante y advierte si existen citas futuras fuera del nuevo rango).

### 3. Frontend

#### [DELETE] [PatientAppointments.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/PatientAppointments.tsx)
- Se elimina `Mis citas`.

#### [NEW] [DoctorDirectory.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/DoctorDirectory.tsx)
- Directorio público de doctores y especialidades (nombre, especialidad, horario, botón **"Ver horarios"**).

#### [NEW] [TeamApprovalsPanel.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/TeamApprovalsPanel.tsx)
- Bandeja de **Aprobaciones críticas** para Médicos/Director + formulario **Proponer cambio** para Secretarias/Médicos + botón **"Avisar al doctor por WhatsApp"**.

#### [NEW] [CloseDayModal.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/CloseDayModal.tsx)
- Modal **"Cerrar día por imprevisto"**: elige fecha, alcance (`todo el día`, `mañana`, `tarde`), etiqueta pública discreta, acción sobre citas (`Por reprogramar` vs `Cancelar todas`) y al ejecutar muestra la lista de pacientes afectados con botones **WhatsApp** y **Google Calendar** en 1 clic.

#### [MODIFY] [BookingModal.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/BookingModal.tsx), [DragDropCalendar.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/DragDropCalendar.tsx), [PendingRequestsInbox.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/PendingRequestsInbox.tsx), [AdminPanel.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/AdminPanel.tsx), [App.tsx](file:///home/antigravity/elKevin24/CitaMed/src/App.tsx)
- Solicitud pública sin login + WhatsApp + llamada.
- Autocompletado de pacientes en recepción.
- Bandeja superior unificada para **`Pendientes`** y **`Por reprogramar`**.
- Notas compartidas mostrando **`notesUpdatedBy` + hora**.
- Enlace **"Agregar a Google Calendar"** dentro de WhatsApp, **invitación automática al correo del doctor** y **series recurrentes (`RRULE`)**.

---

## Arquitectura Recomendada Fase 2 — CitaMed v4 (Seguimiento Médico, Exámenes e Inventario)

Para mantener el código limpio y cuidar la cuota de Firestore, se diseña como **módulo independiente** que se construirá inmediatamente después de estabilizar v3:

### A. Seguimiento Médico, Exámenes y Medicamentos
- **`consultations/{consultationId}`** (vinculada a `appointmentId` y `specialtyId`):
  - Signos vitales básicos (opcional: presión, peso, temperatura, frecuencia).
  - Motivo, evaluación / diagnóstico breve, plan de tratamiento y **fecha sugerida de próximo control** (botón para agendar en 1 clic).
  - **Visibilidad estricta:** solo el **médico titular de la especialidad** (separado de las notas administrativas de recepción si el consultorio requiere secreto médico).
- **`patientExams/{examId}`** (exámenes y estudios):
  - `patientKey` (normalizado desde teléfono o correo), `specialtyId`, `appointmentId`.
  - `examType` (ej. *Hemograma*, *Rayos X*, *Ultrasonido*, *Glucosa*), `status`: `'solicitado' | 'realizado' | 'revisado'`.
  - `resultSummary` (resumen estructurado), `performedAt`, `orderedBy`.
  - *Nota de archivos:* para adjuntar PDFs o imágenes de laboratorio, en el futuro se habilita **Cloud Storage** (requiere proyecto estándar con facturación, ya que no está incluido en Starter Tier).
- **`prescriptions/{prescriptionId}`** (recetas / medicamentos indicados):
  - Lista de ítems `{ medicationName, dose, frequency, durationDays, instructions }`.
  - Botón para **enviar receta/indicaciones por WhatsApp o imprimir PDF** directo desde el navegador (`window.print()`).

### B. Inventario Interno del Consultorio (Kardex)
- **`inventoryItems/{itemId}`**:
  - `name`, `category` (`'medicamento' | 'insumo' | 'laboratorio' | 'otro'`).
  - `sku` / código interno, `unit` (`'unidad' | 'caja' | 'frasco' | 'blister'`).
  - `currentStock`, `minStock` (dispara alerta visual de **stock bajo**).
  - `batchNumber` (lote) y `expirationDate` (alerta de **próximo a vencer** en 30/60 días).
  - `specialtyId` (`'general'` para inventario compartido del consultorio, o específico de una práctica).
- **`inventoryMovements/{movementId}`** (historial auditable, **inmutable**):
  - `itemId`, `type`: `'entrada' | 'salida' | 'ajuste'`.
  - `quantity`, `previousStock`, `newStock`, `reason` (ej. *Compra proveedor*, *Usado en consulta #123*, *Merma por vencimiento*).
  - `appointmentId` (opcional, vincula qué insumos se usaron en una consulta).
  - `createdByEmail`, `createdAt`.
- **Regla de integridad:** todo cambio de stock pasa por una **transacción atómica** en `server.js` que actualiza `currentStock` y crea el registro en `inventoryMovements` al mismo tiempo (nunca permite stock negativo).

---

## Verification Plan (Fase 1 — CitaMed v3)

### Automated Checks
1. `bun install && npm run build` (TypeScript estricto + bundle Vite con `VITE_GOOGLE_CLIENT_ID`).
2. `node --check server.js`.
3. `npx eslint --max-warnings=0 firestore.rules`.
4. Auditoría independiente de `firestore.rules` (exigiendo **score >= 4/5**) antes de liberar en `citamed-db`.

### Manual Verification
1. **Vista pública sin login:** verificar que no existe `Mis citas`, se ve el **Directorio de Doctores**, no se filtra ningún dato personal y se puede solicitar una cita en línea sin login (apartando el bloque como `Ocupado`).
2. **Aislamiento y 2 secretarias:** verificar que `medico` solo ve su agenda, `recepcion` solo ve sus médicos asignados, y al quitar a una secretaria compartida de 1 doctor **conserva** el acceso al otro doctor.
3. **Cerrar día por imprevisto:** probar cerrar un día con citas existentes → verificar bloqueo de bloques libres, citas movidas a *Por reprogramar* y botones de aviso por **WhatsApp / Google Calendar**.
4. **Aprobaciones autónomas + notas con autor + autocompletado:** probar propuesta de cambio desde secretaria → aprobación por el médico → edición de nota compartida mostrando quién la editó y cuándo → autocompletado de paciente sin duplicar datos.
