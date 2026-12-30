import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const ADMIN_EMAIL = 'kevcordon5@gmail.com';
const ALLOWED_STATUSES = new Set(['pendiente', 'confirmada', 'en_consulta', 'completada', 'cancelada']);
const ALLOWED_RECURRENCES = new Set(['unica', 'semanal', 'quincenal', 'mensual']);
const ALLOWED_CHANNELS = new Set(['web', 'llamada', 'whatsapp', 'presencial']);
const DATE_RE = /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/;
const TIME_RE = /^[0-9]{2}:[0-9]{2}$/;
const SLUG_RE = /^[a-z0-9-]{2,50}$/;
const SLOT_ID_RE = /^[a-z0-9-]+_20[0-9]{2}-[0-9]{2}-[0-9]{2}_[0-9]{4}$/;
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const DEFAULT_CLINIC_SETTINGS = {
  clinicName: 'Consultorio CitaMed',
  clinicPhone: '',
  whatsappPhone: '',
  address: '',
};

const DEFAULT_SPECIALTIES = [
  {
    id: 'medicina-general',
    name: 'Medicina General',
    doctorName: 'Dr. Kevin Cordón',
    description: 'Consulta integral de diagnóstico, control preventivo, chequeos anuales y seguimiento clínico.',
    durationMinutes: 30,
    startHour: 8,
    endHour: 17,
    active: true,
    displayOrder: 1,
  },
  {
    id: 'pediatria',
    name: 'Pediatría',
    doctorName: 'Dra. Sofía Morales',
    description: 'Control de crecimiento, vacunación, atención infantil y orientación preventiva familiar.',
    durationMinutes: 30,
    startHour: 8,
    endHour: 16,
    active: true,
    displayOrder: 2,
  },
  {
    id: 'cardiologia',
    name: 'Cardiología',
    doctorName: 'Dr. Alejandro Méndez',
    description: 'Evaluación cardiovascular, control de presión arterial, electrocardiogramas y prevención.',
    durationMinutes: 30,
    startHour: 9,
    endHour: 17,
    active: true,
    displayOrder: 3,
  },
  {
    id: 'dermatologia',
    name: 'Dermatología',
    doctorName: 'Dra. Valeria Castillo',
    description: 'Diagnóstico y tratamiento de afecciones de la piel, evaluación dermatológica y seguimiento.',
    durationMinutes: 30,
    startHour: 9,
    endHour: 16,
    active: true,
    displayOrder: 4,
  },
  {
    id: 'ginecologia',
    name: 'Ginecología',
    doctorName: 'Dra. Camila Herrera',
    description: 'Salud integral femenina, control preventivo anual y acompañamiento prenatal.',
    durationMinutes: 30,
    startHour: 8,
    endHour: 16,
    active: true,
    displayOrder: 5,
  },
];

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const db = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

let specialtiesSeeded = false;

function buildSlotId(specialtyId, date, time) {
  return `${specialtyId}_${date}_${time.replace(':', '')}`;
}

function generateValidTimes(startHour, endHour, durationMinutes) {
  const times = [];
  const totalStart = startHour * 60;
  const totalEnd = endHour * 60;
  for (let m = totalStart; m + durationMinutes <= totalEnd; m += durationMinutes) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    times.push(`${hh}:${mm}`);
  }
  return times;
}

function parseIsoDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function formatUtcDate(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso, days) {
  const { y, m, d } = parseIsoDate(iso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatUtcDate(dt);
}

function diffDaysIso(fromIso, toIso) {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  const msA = Date.UTC(a.y, a.m - 1, a.d);
  const msB = Date.UTC(b.y, b.m - 1, b.d);
  return Math.round((msB - msA) / 86_400_000);
}

function addMonthsClampedIso(iso, monthsToAdd) {
  const { y, m, d } = parseIsoDate(iso);
  const targetZeroMonth = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetZeroMonth / 12);
  const targetMonth = ((targetZeroMonth % 12) + 12) % 12;
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfMonth);
  return formatUtcDate(new Date(Date.UTC(targetYear, targetMonth, clampedDay)));
}

function buildOccurrenceDates(startDate, recurrence, occurrences) {
  const count = recurrence === 'unica' ? 1 : Math.max(1, Math.min(12, occurrences));
  const dates = [];
  for (let i = 0; i < count; i += 1) {
    if (i === 0) {
      dates.push(startDate);
    } else if (recurrence === 'semanal') {
      dates.push(addDaysIso(startDate, i * 7));
    } else if (recurrence === 'quincenal') {
      dates.push(addDaysIso(startDate, i * 14));
    } else if (recurrence === 'mensual') {
      dates.push(addMonthsClampedIso(startDate, i));
    }
  }
  return dates;
}

function isAdminToken(decodedToken) {
  return (
    typeof decodedToken?.email === 'string' &&
    decodedToken.email.toLowerCase() === ADMIN_EMAIL &&
    decodedToken.email_verified === true
  );
}

function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  return sanitizeText(value, 160).toLowerCase();
}

async function checkIsStaffEmail(email, emailVerified) {
  if (!email || !emailVerified) return false;
  const snap = await db.collection('staff').doc(email.toLowerCase()).get();
  return snap.exists && snap.data()?.active === true;
}

async function ensureSpecialtiesSeeded() {
  if (specialtiesSeeded) return { seeded: false };
  const existing = await db.collection('specialties').limit(1).get();
  if (!existing.empty) {
    specialtiesSeeded = true;
    return { seeded: false };
  }
  const batch = db.batch();
  for (const spec of DEFAULT_SPECIALTIES) {
    const ref = db.collection('specialties').doc(spec.id);
    batch.set(ref, spec, { merge: false });
  }
  await batch.commit();
  specialtiesSeeded = true;
  return { seeded: true, count: DEFAULT_SPECIALTIES.length };
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Debes iniciar sesión con Google para continuar.' });
  }
  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Token de autenticación inválido.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    const isAdmin = isAdminToken(decoded);
    const isStaff = isAdmin ? true : await checkIsStaffEmail(email, emailVerified);

    req.user = {
      uid: decoded.uid,
      email,
      email_verified: emailVerified,
      name: decoded.name || '',
      isAdmin,
      isStaff,
    };
    return next();
  } catch (err) {
    console.error('Auth verification failed:', err?.code || err?.message);
    return res.status(401).json({ error: 'Tu sesión expiró o es inválida. Inicia sesión nuevamente.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Acción reservada únicamente al administrador principal del consultorio.' });
  }
  return next();
}

function requireStaffOrAdmin(req, res, next) {
  if (!req.user?.isAdmin && !req.user?.isStaff) {
    return res.status(403).json({ error: 'Acceso restringido al equipo de recepción y médicos.' });
  }
  return next();
}

function isAppointmentOwner(appt, user) {
  if (!appt || !user) return false;
  if (appt.ownerId === user.uid) return true;
  if (user.email_verified && user.email && appt.patientEmail?.toLowerCase() === user.email) {
    return true;
  }
  return false;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '48kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'citamed',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({
    uid: req.user.uid,
    email: req.user.email,
    name: req.user.name,
    isAdmin: req.user.isAdmin,
    isStaff: req.user.isStaff,
    role: req.user.isAdmin ? 'admin' : req.user.isStaff ? 'recepcion' : 'paciente',
  });
});

app.post('/api/bootstrap', async (_req, res) => {
  try {
    const result = await ensureSpecialtiesSeeded();
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Bootstrap error:', err);
    res.status(500).json({ error: 'No fue posible inicializar el catálogo de especialidades.' });
  }
});

// Create single or recurring appointment(s) (patient self-service OR reception on behalf of patient)
app.post('/api/appointments', requireAuth, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const time = sanitizeText(req.body?.time, 5);
    const onBehalfOf = Boolean(req.body?.onBehalfOf) && (req.user.isAdmin || req.user.isStaff);
    const patientName = sanitizeText(req.body?.patientName || (!onBehalfOf ? req.user.name : ''), 100);
    const patientEmail = onBehalfOf
      ? normalizeEmail(req.body?.patientEmail)
      : req.user.email;
    const patientPhone = sanitizeText(req.body?.patientPhone, 30);
    const reason = sanitizeText(req.body?.reason, 300);
    const adminNotes = onBehalfOf ? sanitizeText(req.body?.adminNotes, 300) : '';
    const bookingChannel = onBehalfOf
      ? ALLOWED_CHANNELS.has(req.body?.bookingChannel)
        ? req.body.bookingChannel
        : 'llamada'
      : 'web';
    const recurrence = ALLOWED_RECURRENCES.has(req.body?.recurrence) ? req.body.recurrence : 'unica';
    const rawOccurrences = Number(req.body?.occurrences ?? 1);
    const occurrences = recurrence === 'unica' ? 1 : Math.max(2, Math.min(12, Math.floor(rawOccurrences || 2)));
    const skipConflicts = Boolean(req.body?.skipConflicts);

    if (!SLUG_RE.test(specialtyId)) {
      return res.status(400).json({ error: 'Especialidad no válida.' });
    }
    if (!DATE_RE.test(date)) {
      return res.status(400).json({ error: 'Fecha no válida (usa formato YYYY-MM-DD).' });
    }
    if (!TIME_RE.test(time)) {
      return res.status(400).json({ error: 'Horario no válido.' });
    }
    if (patientName.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre completo del paciente.' });
    }
    if (!onBehalfOf && (!patientEmail || !EMAIL_RE.test(patientEmail))) {
      return res.status(400).json({ error: 'Tu cuenta de Google debe tener un correo válido.' });
    }
    if (onBehalfOf && patientEmail && !EMAIL_RE.test(patientEmail)) {
      return res.status(400).json({ error: 'El correo electrónico ingresado no es válido (puedes dejarlo vacío si el paciente llamó por teléfono).' });
    }
    if (onBehalfOf && !patientEmail && patientPhone.length < 6) {
      return res.status(400).json({ error: 'Ingresa al menos un teléfono o correo del paciente para poder confirmarle su cita.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Indica brevemente el motivo de la consulta.' });
    }

    const specSnap = await db.collection('specialties').doc(specialtyId).get();
    if (!specSnap.exists) {
      return res.status(404).json({ error: 'La especialidad seleccionada no existe.' });
    }
    const spec = specSnap.data();
    if (!spec.active) {
      return res.status(400).json({ error: 'Esta especialidad no está aceptando citas actualmente.' });
    }
    const validTimes = generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes);
    if (!validTimes.includes(time)) {
      return res.status(400).json({ error: 'El bloque horario seleccionado está fuera del horario de atención.' });
    }

    const targetDates = buildOccurrenceDates(date, recurrence, occurrences);
    const nowIso = new Date().toISOString();
    const seriesId = recurrence === 'unica' ? '' : crypto.randomUUID();
    const initialStatus = onBehalfOf ? 'confirmada' : 'pendiente';

    const txResult = await db.runTransaction(async (tx) => {
      const slotRefs = targetDates.map((d) => ({
        date: d,
        slotId: buildSlotId(specialtyId, d, time),
        ref: db.collection('slotAvailability').doc(buildSlotId(specialtyId, d, time)),
      }));
      const slotSnaps = await Promise.all(slotRefs.map((item) => tx.get(item.ref)));

      const conflicts = [];
      const availableItems = [];

      slotRefs.forEach((item, idx) => {
        const snap = slotSnaps[idx];
        if (snap.exists) {
          conflicts.push({
            date: item.date,
            time,
            status: snap.data()?.status || 'booked',
          });
        } else {
          availableItems.push(item);
        }
      });

      if (conflicts.length > 0 && (!skipConflicts || availableItems.length === 0)) {
        const err = new Error(
          conflicts.length === 1 && targetDates.length === 1
            ? conflicts[0].status === 'blocked'
              ? 'Este horario fue bloqueado por el consultorio.'
              : 'Este horario acaba de ser reservado. Elige otro bloque disponible.'
            : `Hay ${conflicts.length} fecha(s) ocupadas o bloqueadas en la serie recurrente.`
        );
        err.statusCode = 409;
        err.conflicts = conflicts;
        throw err;
      }

      const created = [];
      const totalCreated = availableItems.length;

      availableItems.forEach((item, idx) => {
        const appointmentRef = db.collection('appointments').doc();
        const appointmentDoc = {
          ownerId: onBehalfOf ? `recepcion:${req.user.uid}` : req.user.uid,
          patientName,
          patientEmail,
          patientPhone,
          specialtyId: spec.id,
          specialtyName: spec.name,
          doctorName: spec.doctorName,
          date: item.date,
          time,
          slotId: item.slotId,
          reason,
          status: initialStatus,
          adminNotes,
          bookedByRole: onBehalfOf ? 'recepcion' : 'paciente',
          bookingChannel,
          bookedByEmail: req.user.email,
          recurrence: totalCreated > 1 ? recurrence : 'unica',
          seriesId: totalCreated > 1 ? seriesId : '',
          occurrenceIndex: idx + 1,
          occurrenceTotal: totalCreated,
          rescheduledFrom: '',
          googleCalendarEventId: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const slotDoc = {
          specialtyId: spec.id,
          date: item.date,
          time,
          status: 'booked',
          blockLabel: '',
          updatedAt: nowIso,
        };

        tx.set(item.ref, slotDoc);
        tx.set(appointmentRef, appointmentDoc);
        created.push({ id: appointmentRef.id, ...appointmentDoc });
      });

      return { created, skippedConflicts: conflicts };
    });

    return res.status(201).json({
      appointment: txResult.created[0],
      appointments: txResult.created,
      skippedConflicts: txResult.skippedConflicts,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({
        error: err.message,
        conflicts: err.conflicts || [],
      });
    }
    console.error('Create appointment error:', err);
    return res.status(500).json({ error: 'Ocurrió un problema al confirmar la cita. Intenta nuevamente.' });
  }
});

// Reschedule single appointment or future occurrences in a recurring series (atomic swap)
app.patch('/api/appointments/:id/reschedule', requireAuth, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const newDate = sanitizeText(req.body?.date, 10);
    const newTime = sanitizeText(req.body?.time, 5);
    const requestedSpecialtyId = req.body?.specialtyId ? sanitizeText(req.body.specialtyId, 50) : '';
    const scope = req.body?.scope === 'series' ? 'series' : 'single';

    if (!appointmentId) {
      return res.status(400).json({ error: 'Identificador de cita inválido.' });
    }
    if (!DATE_RE.test(newDate) || !TIME_RE.test(newTime)) {
      return res.status(400).json({ error: 'Selecciona una fecha y hora destino válidas.' });
    }

    const appointmentRef = db.collection('appointments').doc(appointmentId);
    const initialSnap = await appointmentRef.get();
    if (!initialSnap.exists) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }
    const baseAppt = initialSnap.data();

    const canAccess =
      req.user.isAdmin || req.user.isStaff || isAppointmentOwner(baseAppt, req.user);
    if (!canAccess) {
      return res.status(403).json({ error: 'No tienes permiso para reagendar esta cita.' });
    }
    if (baseAppt.status === 'completada' || baseAppt.status === 'cancelada') {
      return res.status(400).json({ error: 'No se puede reagendar una cita completada o cancelada.' });
    }

    const targetSpecialtyId =
      requestedSpecialtyId && (req.user.isAdmin || req.user.isStaff)
        ? requestedSpecialtyId
        : baseAppt.specialtyId;

    if (!SLUG_RE.test(targetSpecialtyId)) {
      return res.status(400).json({ error: 'Especialidad destino no válida.' });
    }

    const specSnap = await db.collection('specialties').doc(targetSpecialtyId).get();
    if (!specSnap.exists) {
      return res.status(404).json({ error: 'Especialidad destino no encontrada.' });
    }
    const spec = specSnap.data();
    const validTimes = generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes);
    if (!validTimes.includes(newTime)) {
      return res.status(400).json({ error: 'La hora destino está fuera del horario de atención de esta especialidad.' });
    }

    if (
      scope === 'single' &&
      baseAppt.specialtyId === targetSpecialtyId &&
      baseAppt.date === newDate &&
      baseAppt.time === newTime
    ) {
      return res.json({ appointment: { id: initialSnap.id, ...baseAppt }, appointments: [{ id: initialSnap.id, ...baseAppt }] });
    }

    // Determine target appointment doc refs (single vs remaining occurrences in series)
    let targetDocIds = [appointmentId];
    if (scope === 'series' && baseAppt.seriesId) {
      const seriesSnap = await db
        .collection('appointments')
        .where('seriesId', '==', baseAppt.seriesId)
        .limit(20)
        .get();
      targetDocIds = seriesSnap.docs
        .filter((d) => {
          const data = d.data();
          return (
            data.status !== 'cancelada' &&
            data.status !== 'completada' &&
            data.date >= baseAppt.date
          );
        })
        .sort((a, b) => a.data().date.localeCompare(b.data().date))
        .map((d) => d.id);
      if (!targetDocIds.includes(appointmentId)) {
        targetDocIds.unshift(appointmentId);
      }
    }

    const dayDelta = diffDaysIso(baseAppt.date, newDate);
    const nowIso = new Date().toISOString();

    const updatedList = await db.runTransaction(async (tx) => {
      const apptRefs = targetDocIds.map((id) => db.collection('appointments').doc(id));
      const apptSnaps = await Promise.all(apptRefs.map((ref) => tx.get(ref)));

      const moves = [];
      const oldSlotIdSet = new Set();

      for (const snap of apptSnaps) {
        if (!snap.exists) continue;
        const data = snap.data();
        if (data.status === 'cancelada' || data.status === 'completada') continue;
        const movedDate = snap.id === appointmentId ? newDate : addDaysIso(data.date, dayDelta);
        const newSlotId = buildSlotId(spec.id, movedDate, newTime);
        oldSlotIdSet.add(data.slotId);
        moves.push({
          id: snap.id,
          ref: snap.ref,
          oldData: data,
          movedDate,
          newSlotId,
          oldSlotRef: db.collection('slotAvailability').doc(data.slotId),
          newSlotRef: db.collection('slotAvailability').doc(newSlotId),
        });
      }

      // Check all new target slots (ignoring slots being freed by this very move batch)
      const uniqueNewSlotRefs = [];
      const seenNewIds = new Set();
      for (const m of moves) {
        if (!seenNewIds.has(m.newSlotId)) {
          seenNewIds.add(m.newSlotId);
          uniqueNewSlotRefs.push({ slotId: m.newSlotId, date: m.movedDate, ref: m.newSlotRef });
        }
      }

      const [newSlotSnaps, oldSlotSnaps] = await Promise.all([
        Promise.all(uniqueNewSlotRefs.map((s) => tx.get(s.ref))),
        Promise.all(moves.map((m) => tx.get(m.oldSlotRef))),
      ]);

      const conflicts = [];
      uniqueNewSlotRefs.forEach((s, idx) => {
        const snap = newSlotSnaps[idx];
        if (snap.exists && !oldSlotIdSet.has(s.slotId)) {
          conflicts.push({
            date: s.date,
            time: newTime,
            status: snap.data()?.status || 'booked',
          });
        }
      });

      if (conflicts.length > 0) {
        const err = new Error(
          conflicts.length === 1
            ? conflicts[0].status === 'blocked'
              ? `El bloque ${conflicts[0].date} ${conflicts[0].time} está bloqueado por el consultorio.`
              : `El bloque ${conflicts[0].date} ${conflicts[0].time} ya está ocupado.`
            : `No se puede mover la serie: ${conflicts.length} fecha(s) destino están ocupadas o bloqueadas.`
        );
        err.statusCode = 409;
        err.conflicts = conflicts;
        throw err;
      }

      // Free old slots that aren't immediately reused by the same batch
      moves.forEach((m, idx) => {
        const oldSnap = oldSlotSnaps[idx];
        if (!seenNewIds.has(m.oldData.slotId) && oldSnap.exists && oldSnap.data()?.status === 'booked') {
          tx.delete(m.oldSlotRef);
        }
      });

      // Lock new slots & update appointments
      const results = [];
      for (const m of moves) {
        tx.set(m.newSlotRef, {
          specialtyId: spec.id,
          date: m.movedDate,
          time: newTime,
          status: 'booked',
          blockLabel: '',
          updatedAt: nowIso,
        });

        const rescheduledFrom = `${m.oldData.date} ${m.oldData.time}`;
        const nextStatus =
          req.user.isAdmin || req.user.isStaff ? m.oldData.status : 'pendiente';
        const patch = {
          specialtyId: spec.id,
          specialtyName: spec.name,
          doctorName: spec.doctorName,
          date: m.movedDate,
          time: newTime,
          slotId: m.newSlotId,
          status: nextStatus,
          rescheduledFrom,
          updatedAt: nowIso,
        };
        tx.update(m.ref, patch);
        results.push({ id: m.id, ...m.oldData, ...patch });
      }

      return results;
    });

    const primary = updatedList.find((a) => a.id === appointmentId) || updatedList[0];
    return res.json({
      appointment: primary,
      appointments: updatedList,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ error: err.message, conflicts: err.conflicts || [] });
    }
    console.error('Reschedule appointment error:', err);
    return res.status(500).json({ error: 'No fue posible reagendar la cita.' });
  }
});

// Save Google Calendar event ID on appointment(s)
app.patch('/api/appointments/:id/calendar-link', requireAuth, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const eventId = sanitizeText(req.body?.googleCalendarEventId ?? '', 180);
    const applyToSeries = Boolean(req.body?.applyToSeries);

    const apptRef = db.collection('appointments').doc(appointmentId);
    const snap = await apptRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }
    const appt = snap.data();
    if (!req.user.isAdmin && !req.user.isStaff && !isAppointmentOwner(appt, req.user)) {
      return res.status(403).json({ error: 'No tienes permiso para actualizar el enlace de calendario.' });
    }

    const nowIso = new Date().toISOString();
    if (applyToSeries && appt.seriesId) {
      const seriesSnap = await db
        .collection('appointments')
        .where('seriesId', '==', appt.seriesId)
        .limit(20)
        .get();
      const batch = db.batch();
      for (const docSnap of seriesSnap.docs) {
        batch.update(docSnap.ref, { googleCalendarEventId: eventId, updatedAt: nowIso });
      }
      await batch.commit();
    } else {
      await apptRef.update({ googleCalendarEventId: eventId, updatedAt: nowIso });
    }

    return res.json({ ok: true, googleCalendarEventId: eventId });
  } catch (err) {
    console.error('Calendar link update error:', err);
    return res.status(500).json({ error: 'No se pudo guardar el vínculo con Google Calendar.' });
  }
});

// Cancel single appointment or remaining occurrences in a series
app.patch('/api/appointments/:id/cancel', requireAuth, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const scope = req.body?.scope === 'series' ? 'series' : 'single';
    if (!appointmentId) {
      return res.status(400).json({ error: 'Identificador de cita inválido.' });
    }

    const appointmentRef = db.collection('appointments').doc(appointmentId);
    const preSnap = await appointmentRef.get();
    if (!preSnap.exists) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }
    const baseAppt = preSnap.data();
    if (!req.user.isAdmin && !req.user.isStaff && !isAppointmentOwner(baseAppt, req.user)) {
      return res.status(403).json({ error: 'No tienes permiso para cancelar esta cita.' });
    }

    let docIds = [appointmentId];
    if (scope === 'series' && baseAppt.seriesId) {
      const seriesSnap = await db
        .collection('appointments')
        .where('seriesId', '==', baseAppt.seriesId)
        .limit(20)
        .get();
      docIds = seriesSnap.docs
        .filter((d) => {
          const data = d.data();
          return data.status !== 'cancelada' && data.status !== 'completada' && data.date >= baseAppt.date;
        })
        .map((d) => d.id);
      if (!docIds.includes(appointmentId)) docIds.unshift(appointmentId);
    }

    const nowIso = new Date().toISOString();
    const cancelledList = await db.runTransaction(async (tx) => {
      const refs = docIds.map((id) => db.collection('appointments').doc(id));
      const snaps = await Promise.all(refs.map((r) => tx.get(r)));
      const slotRefs = snaps
        .filter((s) => s.exists)
        .map((s) => ({ apptSnap: s, slotRef: db.collection('slotAvailability').doc(s.data().slotId) }));
      const slotSnaps = await Promise.all(slotRefs.map((item) => tx.get(item.slotRef)));

      const updated = [];
      slotRefs.forEach((item, idx) => {
        const appt = item.apptSnap.data();
        if (appt.status === 'cancelada' || appt.status === 'completada') {
          if (item.apptSnap.id === appointmentId && docIds.length === 1) {
            const err = new Error(
              appt.status === 'cancelada'
                ? 'Esta cita ya se encuentra cancelada.'
                : 'No es posible cancelar una cita que ya fue completada.'
            );
            err.statusCode = 400;
            throw err;
          }
          return;
        }
        const slotSnap = slotSnaps[idx];
        if (slotSnap.exists && slotSnap.data()?.status === 'booked') {
          tx.delete(item.slotRef);
        }
        tx.update(item.apptSnap.ref, { status: 'cancelada', updatedAt: nowIso });
        updated.push({ id: item.apptSnap.id, ...appt, status: 'cancelada', updatedAt: nowIso });
      });

      return updated;
    });

    return res.json({
      appointment: cancelledList[0] || { id: appointmentId, ...baseAppt, status: 'cancelada' },
      cancelledCount: cancelledList.length,
    });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Cancel appointment error:', err);
    return res.status(500).json({ error: 'No se pudo cancelar la cita.' });
  }
});

// Reception/Admin status and clinical notes update
app.patch('/api/admin/appointments/:id', requireAuth, requireStaffOrAdmin, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const nextStatus = req.body?.status !== undefined ? sanitizeText(req.body.status, 20) : undefined;
    const nextNotes = req.body?.adminNotes !== undefined ? sanitizeText(req.body.adminNotes, 300) : undefined;

    if (!appointmentId) {
      return res.status(400).json({ error: 'Identificador de cita inválido.' });
    }
    if (nextStatus !== undefined && !ALLOWED_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Estado de cita no permitido.' });
    }

    const appointmentRef = db.collection('appointments').doc(appointmentId);
    const nowIso = new Date().toISOString();

    const updated = await db.runTransaction(async (tx) => {
      const apptSnap = await tx.get(appointmentRef);
      if (!apptSnap.exists) {
        const err = new Error('Cita no encontrada.');
        err.statusCode = 404;
        throw err;
      }
      const appt = apptSnap.data();
      const targetStatus = nextStatus ?? appt.status;
      const targetNotes = nextNotes ?? appt.adminNotes ?? '';
      const slotRef = db.collection('slotAvailability').doc(appt.slotId);
      const slotSnap = await tx.get(slotRef);

      if (appt.status !== 'cancelada' && targetStatus === 'cancelada') {
        if (slotSnap.exists && slotSnap.data()?.status === 'booked') {
          tx.delete(slotRef);
        }
      } else if (appt.status === 'cancelada' && targetStatus !== 'cancelada') {
        if (slotSnap.exists) {
          const err = new Error('No se puede reactivar: el horario ya está ocupado o bloqueado.');
          err.statusCode = 409;
          throw err;
        }
        tx.set(slotRef, {
          specialtyId: appt.specialtyId,
          date: appt.date,
          time: appt.time,
          status: 'booked',
          blockLabel: '',
          updatedAt: nowIso,
        });
      }

      tx.update(appointmentRef, {
        status: targetStatus,
        adminNotes: targetNotes,
        updatedAt: nowIso,
      });

      return {
        id: apptSnap.id,
        ...appt,
        status: targetStatus,
        adminNotes: targetNotes,
        updatedAt: nowIso,
      };
    });

    return res.json({ appointment: updated });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Admin update appointment error:', err);
    return res.status(500).json({ error: 'No se pudo actualizar la cita.' });
  }
});

// Block/unblock slots (Reception or Admin)
app.post('/api/admin/blocks', requireAuth, requireStaffOrAdmin, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const blockLabel = sanitizeText(req.body?.blockLabel || 'Horario bloqueado', 80) || 'Horario bloqueado';
    const rawTimes = Array.isArray(req.body?.times) ? req.body.times : [];

    if (!SLUG_RE.test(specialtyId) || !DATE_RE.test(date)) {
      return res.status(400).json({ error: 'Especialidad o fecha no válida.' });
    }
    const uniqueTimes = [...new Set(rawTimes.map((t) => sanitizeText(t, 5)).filter((t) => TIME_RE.test(t)))];
    if (uniqueTimes.length === 0 || uniqueTimes.length > 24) {
      return res.status(400).json({ error: 'Selecciona entre 1 y 24 bloques horarios para bloquear.' });
    }

    const specSnap = await db.collection('specialties').doc(specialtyId).get();
    if (!specSnap.exists) {
      return res.status(404).json({ error: 'Especialidad no encontrada.' });
    }
    const spec = specSnap.data();
    const validTimes = new Set(generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes));
    const filteredTimes = uniqueTimes.filter((t) => validTimes.has(t));
    if (filteredTimes.length === 0) {
      return res.status(400).json({ error: 'Ninguno de los horarios pertenece a esta especialidad.' });
    }

    const nowIso = new Date().toISOString();
    const result = await db.runTransaction(async (tx) => {
      const refs = filteredTimes.map((time) => ({
        time,
        slotId: buildSlotId(specialtyId, date, time),
        ref: db.collection('slotAvailability').doc(buildSlotId(specialtyId, date, time)),
      }));
      const snaps = await Promise.all(refs.map((item) => tx.get(item.ref)));

      let blockedCount = 0;
      let skippedBooked = 0;

      refs.forEach((item, idx) => {
        const snap = snaps[idx];
        if (snap.exists && snap.data()?.status === 'booked') {
          skippedBooked += 1;
          return;
        }
        tx.set(item.ref, {
          specialtyId,
          date,
          time: item.time,
          status: 'blocked',
          blockLabel,
          updatedAt: nowIso,
        });
        blockedCount += 1;
      });

      return { blockedCount, skippedBooked };
    });

    if (result.blockedCount === 0 && result.skippedBooked > 0) {
      return res.status(409).json({
        error: 'El bloque ya tiene una cita reservada. Cancela o reagenda la cita antes de bloquear ese horario.',
      });
    }

    return res.status(201).json({ ok: true, ...result });
  } catch (err) {
    console.error('Block slots error:', err);
    return res.status(500).json({ error: 'No se pudo bloquear el horario seleccionado.' });
  }
});

app.delete('/api/admin/blocks/:slotId', requireAuth, requireStaffOrAdmin, async (req, res) => {
  try {
    const slotId = sanitizeText(req.params.slotId, 80);
    if (!SLOT_ID_RE.test(slotId)) {
      return res.status(400).json({ error: 'Identificador de bloque inválido.' });
    }

    const slotRef = db.collection('slotAvailability').doc(slotId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(slotRef);
      if (!snap.exists) {
        return;
      }
      if (snap.data()?.status !== 'blocked') {
        const err = new Error('Este bloque corresponde a una cita reservada y no puede desbloquearse aquí.');
        err.statusCode = 409;
        throw err;
      }
      tx.delete(slotRef);
    });

    return res.json({ ok: true, slotId });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Unblock slot error:', err);
    return res.status(500).json({ error: 'No se pudo liberar el bloque horario.' });
  }
});

// Staff / Secretary management (Admin ONLY: kevcordon5@gmail.com)
app.get('/api/admin/staff', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const snap = await db.collection('staff').limit(30).get();
    const staff = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.email || '').localeCompare(b.email || ''));
    return res.json({ staff });
  } catch (err) {
    console.error('List staff error:', err);
    return res.status(500).json({ error: 'No se pudo cargar el equipo autorizado.' });
  }
});

app.post('/api/admin/staff', requireAuth, requireAdmin, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const name = sanitizeText(req.body?.name, 100);

    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido de Google.' });
    }
    if (email === ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Tu correo ya es el administrador principal.' });
    }
    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre de la secretaria o asistente.' });
    }

    const nowIso = new Date().toISOString();
    const staffDoc = {
      email,
      name,
      role: 'recepcion',
      active: true,
      addedBy: req.user.email,
      createdAt: nowIso,
    };

    await db.collection('staff').doc(email).set(staffDoc);
    return res.status(201).json({ member: { id: email, ...staffDoc } });
  } catch (err) {
    console.error('Add staff error:', err);
    return res.status(500).json({ error: 'No se pudo agregar al integrante de recepción.' });
  }
});

app.delete('/api/admin/staff/:email', requireAuth, requireAdmin, async (req, res) => {
  try {
    const email = normalizeEmail(decodeURIComponent(req.params.email || ''));
    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Correo electrónico no válido.' });
    }
    await db.collection('staff').doc(email).delete();
    return res.json({ ok: true, email });
  } catch (err) {
    console.error('Delete staff error:', err);
    return res.status(500).json({ error: 'No se pudo revocar el acceso.' });
  }
});

// Public clinic contact settings (Admin ONLY write)
app.put('/api/admin/settings', requireAuth, requireAdmin, async (req, res) => {
  try {
    const clinicName = sanitizeText(req.body?.clinicName || DEFAULT_CLINIC_SETTINGS.clinicName, 100);
    const clinicPhone = sanitizeText(req.body?.clinicPhone, 30);
    const whatsappPhone = sanitizeText(req.body?.whatsappPhone, 30);
    const address = sanitizeText(req.body?.address, 180);

    if (clinicName.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre del consultorio.' });
    }

    const settingsDoc = {
      clinicName,
      clinicPhone,
      whatsappPhone,
      address,
      updatedAt: new Date().toISOString(),
    };

    await db.collection('clinicSettings').doc('default').set(settingsDoc);
    return res.json({ settings: settingsDoc });
  } catch (err) {
    console.error('Update clinic settings error:', err);
    return res.status(500).json({ error: 'No se pudo guardar la configuración del consultorio.' });
  }
});

const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: '1d', index: false }));
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.status(503).send('Aplicación no compilada. Ejecuta npm run build.');
  });
}

const port = Number(process.env.PORT) || 8080;
const host = process.env.HOST || (process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1');

app.listen(port, host, () => {
  console.log(`CitaMed listening on http://localhost:${port}`);
});
