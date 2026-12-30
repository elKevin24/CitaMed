# Plan Técnico y QA — CitaMed v4 (Ficha Médica + Rol Enfermería + Inventario Kardex)

## Objetivo

Incorporar en **CitaMed v4** el flujo clínico real de consultorio (**Recepción → Enfermería/Asistente → Médico → Salida/Dispensación**) y el **Inventario Interno Mixto (General + Por Especialidad)** sin romper la ligereza de Starter Tier (`$0`), evitando índices compuestos frágiles y aplicando aislamiento estricto de secreto médico.

> [!CAUTION]
> **Recordatorio Google Cloud Starter Tier (`$0`):**
> Mientras el proyecto `praxis-lane-ktpdm` opere en Starter Tier sin facturación ni acuerdo BAA/cumplimiento sanitario, las fichas clínicas deben usarse con **datos de prueba / validación operativa**. Antes de ingresar expedientes médicos reales de pacientes, el proyecto debe migrarse a facturación estándar de Google Cloud.

---

## 1. Flujo Operativo y Separación de Roles (`recepcion` · `enfermeria` · `medico`)

Incorporamos el rol **`enfermeria`** (Asistente Clínica / Enfermera) junto a **`recepcion`** (Secretaria) y **`medico`**, todos aislados por `specialtyIds`:

```mermaid
flowchart LR
  P["1. Recepción (recepcion)\nDocumentación + ingreso\n(sin mezclar familiares)"] --> E["2. Enfermería (enfermeria)\nSignos vitales, alergias,\nmedicamentos actuales e insumos"]
  E --> M["3. Médico (medico)\nNota privada + diagnóstico,\nreceta, exámenes y próximo control"]
  M --> S["4. Salida (recepcion / enfermeria)\nImprimir/WhatsApp receta,\ndispensar inventario y agendar control"]
```

> [!TIP]
> **Consultorios pequeños (1 sola asistente):** si una misma persona hace recepción y enfermería para un doctor, se le asigna el rol **`enfermeria`**, que incluye permisos de agenda/documentación + toma de signos vitales + entrega de recetas (manteniendo oculta únicamente la nota privada del médico).

### Matriz de Permisos v4 (Aislada por `specialtyIds`)

| Módulo / Acción | Secretaria (`recepcion`) | Enfermería / Asistente (`enfermeria`) | Médico (`medico`) | Director / Admin |
|---|---|---|---|---|
| Agenda, Drag & Drop, WhatsApp, GCal | ✅ (sus médicos) | ✅ (sus médicos) | ✅ (su agenda) | ✅ |
| **Ficha de paciente**: documentación (DPI, edad, contacto, familiares con mismo tel.) | ✅ Crear / editar | ✅ Crear / editar | ✅ Crear / editar | ✅ |
| **Antecedentes base**: alergias y medicamentos actuales que toma el paciente | 👁️ Solo lectura (alertas) | ✅ Crear / editar | ✅ Crear / editar | ✅ |
| **Triaje / Signos vitales** (presión, peso, talla, temp., SpO2, FC) | ❌ No edita (👁️ opcional o bloqueado, ver diseño: solo `enfermeria`/`medico`) | ✅ Crear / editar | ✅ Crear / editar | ✅ |
| **Nota clínica reservada y diagnóstico privado** (`/clinicalPrivateNotes`) | ❌ **Bloqueado en Firestore y API** | ❌ **Bloqueado en Firestore y API** | ✅ **Exclusivo médico titular** | Solo soporte técnico (`isAdmin`) |
| **Exámenes** (solicitud, estado y link externo a resultados) | 👁️ Ver orden para entregar al paciente | ✅ Pre-cargar / marcar realizado | ✅ Ordenar / revisar | ✅ |
| **Receta, indicaciones al paciente y fecha de próximo control** | 👁️ Ver / imprimir PDF / enviar WhatsApp / agendar control en 1 clic | ✅ Apuntar borrador / ver / imprimir / agendar control | ✅ Prescribir / editar / firmar | ✅ |
| **Inventario general (`scope: 'general'`)** | ✅ Dispensar receta / ver stock | ✅ Consumir en consulta / dispensar / entradas | ✅ Todo | ✅ |
| **Inventario privado de un médico (`scope: specialtyId`)** | ✅ Solo si tiene ese `specialtyId` (dispensar) | ✅ Solo si tiene ese `specialtyId` | ✅ Solo su `specialtyId` | ✅ |
| **Ajuste manual o anulación de movimiento Kardex** | ❌ (solo con solicitud o rol superior) | ✅ Anulación con motivo auditable | ✅ Ajuste / anulación | ✅ |

---

## 2. Arquitectura de Datos en Firestore (`citamed-db`)

Diseñada para **mínimas lecturas** (1 documento consolidado por consulta + 1 documento separado para secreto médico) y **consultas sin índices compuestos complejos** (filtrando por clave primaria o un `where` simple + ordenamiento en memoria sobre lotes acotados `limit(50)`).

### A. `/patients/{patientId}` — Ficha Maestra y Documentación
Resuelve el problema de **familiares con el mismo teléfono/WhatsApp** (ej. madre e hijos):
- `specialtyId`: práctica médica propietaria de este expediente (aislamiento estricto entre doctores).
- `fullName`, `normalizedPhone`, `phone`, `email`.
- `documentId` (DPI / pasaporte / código interno, opcional), `birthDate` (`YYYY-MM-DD`, opcional), `sex` (`'F' | 'M' | 'otro' | ''`), `address`, `emergencyContact`.
- **Resumen clínico visible en cabecera** (editable solo por `enfermeria` / `medico`):
  - `allergies`: texto corto destacado en rojo si no está vacío (ej. *"Penicilina, AINEs"*).
  - `chronicConditions`: antecedentes relevantes.
  - `currentMedications`: medicamentos que el paciente toma actualmente.
- `createdAt`, `updatedAt`, `updatedBy`.

### B. `/clinicalEncounters/{encounterId}` — Encuentro Clínico Operativo
Un solo documento por atención médica (vinculado a `appointmentId` si nació de una cita, o consulta directa):
- `patientId`, `patientName`, `specialtyId`, `specialtyName`, `doctorName`, `appointmentId`, `date`.
- `status`: `'en_triaje' | 'en_consulta' | 'finalizada'`.
- **`vitals`** (editable por `enfermeria` y `medico`; **oculto a `recepcion`** en API o solo lectura según regla: lo dejamos restringido a `enfermeria` + `medico` para máxima privacidad clínica):
  - `weightKg`, `heightCm`, `bloodPressure` (`120/80`), `temperatureC`, `heartRateBpm`, `oxygenSatPct`, `glucoseMgDl`, `recordedBy`, `recordedAt`.
- **`nursingNotes`**: observaciones de enfermería / preparación + medicamentos apuntados al ingreso.
- **`prescriptions`** (arreglo estructurado, visible a `recepcion` para imprimir/entregar/dispensar):
  - `{ id, inventoryItemId?, medicationName, dose, frequency, duration, instructions, quantityToDispense?, dispensedMovementId? }`.
- **`exams`** (arreglo estructurado):
  - `{ id, examType, status: 'solicitado' | 'realizado' | 'revisado', instructions, resultSummary, externalUrl?, updatedAt }`.
- **`patientInstructions`**: indicaciones generales impresas en la receta.
- **`nextFollowUpDate`** (`YYYY-MM-DD`, opcional) + `nextFollowUpNotes`: habilita en Recepción el botón **"Agendar próximo control en 1 clic"**.

### C. `/clinicalPrivateNotes/{encounterId}` — Secreto Médico Estricto
Documento **separado** (mismo ID `encounterId`) porque Firestore Security Rules evalúa permisos a nivel de documento completo:
- `encounterId`, `patientId`, `specialtyId`.
- `clinicalEvolution`: anamnesis / historia de la enfermedad actual.
- `diagnosis`: impresión diagnóstica / código CIE-10 opcional.
- `privateDoctorNotes`: notas confidenciales exclusivas del médico.
- `updatedByEmail`, `updatedAt`.
- **Regla dura**: ni `recepcion` ni `enfermeria` tienen `get`/`list` en `firestore.rules` ni acceso en `server.js`.

### D. `/inventoryItems/{itemId}` — Catálogo y Stock Actual
- `scope`: `'general'` (compartido por la clínica) o `specialtyId` (bodega privada de esa especialidad).
- `name`, `category` (`'medicamento' | 'insumo' | 'laboratorio' | 'otro'`), `sku`, `unit` (`'unidad' | 'tableta' | 'ampolla' | 'frasco' | 'caja' | 'blister'`).
- `currentStock` (número `>= 0`), `minStock` (dispara badge **Stock bajo** cuando `currentStock <= minStock`).
- `activeBatch` (lote actual), `nextExpirationDate` (`YYYY-MM-DD`, opcional — dispara badge **Vence pronto** a <= 60 días y **Vencido** si `< hoy`).
- `active`: `boolean`, `updatedAt`, `updatedBy`.

### E. `/inventoryMovements/{movementId}` — Kardex Inmutable
- `itemId`, `itemName`, `scope`, `type`: `'entrada' | 'consumo_consulta' | 'dispensacion_receta' | 'ajuste' | 'anulacion'`.
- `quantity` (`> 0`), `delta` (`+quantity` o `-quantity`), `previousStock`, `newStock`.
- `batchNumber`, `expirationDate`.
- `encounterId`, `appointmentId`, `patientName` (trazabilidad de en quién se usó/dispensó).
- `idempotencyKey`: ej. `dispense_${encounterId}_${prescriptionItemId}` — si la secretaria hace doble clic en "Dispensar", la transacción detecta que ya se procesó y **no descuenta dos veces**.
- `reversalOfMovementId`: si hubo un error, crea un contra-movimiento `'anulacion'` y marca el original como `reversedByMovementId` (jamás se borra una fila del Kardex).
- `reason`, `createdByEmail`, `createdByName`, `createdByRole`, `createdAt`.

---

## 3. Cambios Propuestos por Archivo

### Esquema y Seguridad
- **[MODIFY] [firebase-blueprint.json](file:///home/antigravity/elKevin24/CitaMed/firebase-blueprint.json)** y **[MODIFY] [src/types.ts](file:///home/antigravity/elKevin24/CitaMed/src/types.ts)**:
  - Ampliar `StaffRole` a `'recepcion' | 'enfermeria' | 'medico'`.
  - Definir `PatientRecord`, `ClinicalEncounter`, `ClinicalPrivateNote`, `PrescriptionItem`, `ExamOrder`, `InventoryItem` e `InventoryMovement`.
- **[MODIFY] [firestore.rules](file:///home/antigravity/elKevin24/CitaMed/firestore.rules)** *(vía subagente obligatorio `firestore-rules-author` + auditoría independiente `>= 4/5`)*:
  - Actualizar `hasStaffAccessToSpecialty(specialtyId)` para incluir `'enfermeria'`.
  - Agregar helpers `isDoctorForSpecialty(specialtyId)` y `isClinicalStaffForSpecialty(specialtyId)` (`enfermeria` o `medico`).
  - `/patients/{id}` y `/clinicalEncounters/{id}`: lectura solo personal activo asignado a `resource.data.specialtyId` (o `isAdmin()`); escrituras cliente bloqueadas.
  - `/clinicalPrivateNotes/{id}`: lectura **exclusiva** `isAdmin() || isDoctorForSpecialty(resource.data.specialtyId)`; escrituras cliente bloqueadas.
  - `/inventoryItems/{id}` y `/inventoryMovements/{id}`: lectura para personal activo si `resource.data.scope == 'general'` o `hasStaffAccessToSpecialty(resource.data.scope)`; escrituras cliente bloqueadas.

### Backend Transaccional
- **[MODIFY] [server.js](file:///home/antigravity/elKevin24/CitaMed/server.js)**:
  - Soportar rol `'enfermeria'` en `ALLOWED_STAFF_ROLES`, `POST /api/admin/staff` y `/api/team/requests`.
  - **Pacientes**:
    - `GET /api/clinical/patients?specialtyId=...&q=...`: busca fichas por nombre, teléfono o DPI dentro de la especialidad (mostrando todos los familiares que compartan número).
    - `POST /api/clinical/patients` y `PATCH /api/clinical/patients/:id`: `recepcion` edita documentación; solo `enfermeria`/`medico` editan `allergies`, `chronicConditions`, `currentMedications`.
  - **Encuentros clínicos y receta**:
    - `GET /api/clinical/patients/:id/history`: devuelve ficha + últimos encuentros (`limit(30)`), incluyendo `privateNote` **solo** si `req.user.role === 'medico' || req.user.isAdmin` y ocultando signos vitales crudos a `recepcion` si no corresponden a la entrega de salida.
    - `POST /api/clinical/encounters` y `PATCH /api/clinical/encounters/:id`: validación por sección según rol (`enfermeria` → triaje/borrador; `medico` → todo + guarda en transacción `clinicalPrivateNotes/{id}`).
  - **Inventario y Kardex**:
    - `GET /api/inventory/items?scope=...`, `POST /api/inventory/items`, `PATCH /api/inventory/items/:id`.
    - `GET /api/inventory/movements?itemId=...`.
    - `POST /api/inventory/movements`: **transacción atómica** con validación `Number.isFinite`, `quantity > 0`, bloqueo de stock negativo (`409`), verificación de `idempotencyKey` (`doc('inventoryIdempotency/' + key)` o referencia determinista) para dispensación de recetas, y actualización inteligente de `nextExpirationDate` en entradas.
    - `POST /api/inventory/movements/:id/reverse`: anulación auditable en transacción atómica (restaura/revierte stock siempre que no deje stock negativo).

### Frontend Clínico e Inventario
- **[MODIFY] [src/api.ts](file:///home/antigravity/elKevin24/CitaMed/src/api.ts)** y **[MODIFY] [src/App.tsx](file:///home/antigravity/elKevin24/CitaMed/src/App.tsx)**:
  - Nuevas pestañas en la barra superior del personal: **`Agenda`**, **`Pacientes / Fichas`**, **`Inventario`** y **`Gestión`**.
  - Acceso directo **"Abrir ficha / Triaje / Receta"** desde cualquier cita en [DragDropCalendar.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/DragDropCalendar.tsx) y [AdminPanel.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/AdminPanel.tsx).
- **[NEW] `src/components/ClinicalWorkspace.tsx`** + **`src/components/PrescriptionPrintModal.tsx`**:
  - Buscador/selector de paciente con detección de familiares que comparten teléfono.
  - Cabecera fija con **alerta roja de alergias** y medicamentos actuales.
  - Pestañas adaptadas al rol:
    - *Documentación* (`recepcion`, `enfermeria`, `medico`).
    - *Signos Vitales y Enfermería* (`enfermeria`, `medico`) + registro rápido de insumos usados en consulta.
    - *Evaluación Privada del Médico* (**solo visible para `medico`**).
    - *Receta, Exámenes y Próxima Cita* (con selector de medicamentos del inventario, botón **Dispensar de bodega**, botón **Imprimir Receta PDF (`@media print`)**, botón **Enviar indicaciones por WhatsApp / Correo**, y botón **Agendar próximo control** pre-llenando `BookingModal` en la fecha sugerida).
- **[NEW] `src/components/InventoryPanel.tsx`**:
  - Selector de bodega: **Inventario General del Consultorio** vs **Inventario por Especialidad**.
  - KPIs y filtros rápidos: *Todos*, *Stock bajo*, *Próximos a vencer (<= 60 días) / Vencidos*.
  - Acciones rápidas: *Registrar entrada (compra/lote/vencimiento)*, *Registrar salida/consumo*, *Ver Kardex auditable* y *Anular movimiento por error*.
- **[MODIFY] [src/components/TeamApprovalsPanel.tsx](file:///home/antigravity/elKevin24/CitaMed/src/components/TeamApprovalsPanel.tsx)**:
  - Permitir elegir rol **`Secretaria / Recepción`**, **`Enfermería / Asistente Clínica`** o **`Médico`** al dar de alta personal o enviar solicitudes de aprobación.

---

## 4. Plan de Verificación y QA Adversarial (Estándar `AGENTS.md`)

1. **Compilación, Reglas y Auditoría**:
   - `npm run build` (`tsc --noEmit` + Vite con `VITE_GOOGLE_CLIENT_ID` verificado), `node --check server.js`, `npx eslint --max-warnings=0 firestore.rules`.
   - Subagente `firestore-rules-author` + auditoría independiente (`score >= 4/5`).
2. **Pruebas de Invariantes y Casos Borde (Backend)**:
   - **Privacidad por rol**: verificar que un usuario `recepcion` o `enfermeria` nunca recibe `clinicalPrivateNotes` en `GET /api/clinical/patients/:id/history` y recibe `403` si intenta escribir diagnóstico privado.
   - **Familiares con mismo teléfono**: crear 2 pacientes con `5555-1234` (madre e hijo) y verificar que sus historiales, alergias y recetas permanecen 100% separados.
   - **Integridad de Kardex**: probar `NaN`, cantidades `<= 0`, intento de salida mayor que `currentStock` (`409` sin modificar stock), doble envío con el mismo `idempotencyKey` (no descuenta dos veces) y anulación de movimiento (`reverse`).
   - **Aislamiento de inventario privado**: verificar que personal de `pediatria` puede usar inventario `'general'` y `'pediatria'`, pero recibe `403` sobre inventario privado de `'cardiologia'`.
3. **Resiliencia Frontend, Impresión y Móvil**:
   - Verificar estados vacíos, carga y error en `ClinicalWorkspace` e `InventoryPanel`.
   - Verificar hoja limpia de impresión `@media print` para la receta (ocultando menús/botones y mostrando membrete del consultorio, médico, paciente, medicamentos, indicaciones y fecha de próximo control).
   - Revisar responsive en `1280×800` y `390×844` + smoke tests HTTP en vivo antes de cerrar.
