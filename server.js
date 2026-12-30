import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const ADMIN_EMAIL = 'kevcordon5@gmail.com';
const ALLOWED_STATUSES = new Set(['pendiente', 'confirmada', 'en_consulta', 'completada', 'cancelada']);
const ALLOWED_RECURRENCES = new Set(['unica', 'semanal', 'quincenal', 'mensual']);
const ALLOWED_CHANNELS = new Set(['web', 'llamada', 'whatsapp', 'presencial']);
const ALLOWED_STAFF_ROLES = new Set(['recepcion', 'medico']);
const ALLOWED_REQUEST_TYPES = new Set(['add_staff', 'remove_staff', 'add_doctor', 'update_specialty']);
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
    doctorEmail: '',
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
    doctorEmail: '',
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
    doctorEmail: '',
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
    doctorEmail: '',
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
    doctorEmail: '',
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

// In-memory rate limit for public unauthenticated booking requests (max 5 per IP per hour)
const publicRequestHits = new Map();
const PUBLIC_RATE_LIMIT_MAX = 5;
const PUBLIC_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

function checkPublicRateLimit(ip) {
  const now = Date.now();
  if (publicRequestHits.size > 500) {
    for (const [k, timestamps] of publicRequestHits.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < PUBLIC_RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) publicRequestHits.delete(k);
      else publicRequestHits.set(k, fresh);
    }
  }
  const key = ip || 'unknown';
  const entry = (publicRequestHits.get(key) || []).filter((ts) => now - ts < PUBLIC_RATE_LIMIT_WINDOW_MS);
  if (entry.length >= PUBLIC_RATE_LIMIT_MAX) {
    publicRequestHits.set(key, entry);
    return false;
  }
  entry.push(now);
  publicRequestHits.set(key, entry);
  return true;
}

function getClinicTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guatemala',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function buildSlotId(specialtyId, date, time) {
  return `${specialtyId}_${date}_${time.replace(':', '')}`;
}

function slugifySpecialty(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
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
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

function addMonthsClampedIso(iso, monthsToAdd) {
  const { y, m, d } = parseIsoDate(iso);
  const targetZeroMonth = m - 1 + monthsToAdd;
  const targetYear = y + Math.floor(targetZeroMonth / 12);
  const targetMonth = ((targetZeroMonth % 12) + 12) % 12;
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return formatUtcDate(new Date(Date.UTC(targetYear, targetMonth, Math.min(d, lastDayOfMonth))));
}

function buildOccurrenceDates(startDate, recurrence, occurrences) {
  const count = recurrence === 'unica' ? 1 : Math.max(1, Math.min(12, occurrences));
  const dates = [];
  for (let i = 0; i < count; i += 1) {
    if (i === 0) dates.push(startDate);
    else if (recurrence === 'semanal') dates.push(addDaysIso(startDate, i * 7));
    else if (recurrence === 'quincenal') dates.push(addDaysIso(startDate, i * 14));
    else if (recurrence === 'mensual') dates.push(addMonthsClampedIso(startDate, i));
  }
  return dates;
}

function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  return sanitizeText(value, 160).toLowerCase();
}

function normalizeSpecialtyIds(input) {
  if (!Array.isArray(input)) return [];
  return [...new Set(input.map((v) => sanitizeText(v, 50)).filter((v) => SLUG_RE.test(v)))].slice(0, 20);
}

function isAdminToken(decodedToken) {
  return (
    typeof decodedToken?.email === 'string' &&
    decodedToken.email.toLowerCase() === ADMIN_EMAIL &&
    decodedToken.email_verified === true
  );
}

async function getStaffRecord(email, emailVerified) {
  if (!email || !emailVerified) return null;
  const snap = await db.collection('staff').doc(email.toLowerCase()).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (data?.active !== true) return null;
  const role = ALLOWED_STAFF_ROLES.has(data.role) ? data.role : 'recepcion';
  const specialtyIds = Array.isArray(data.specialtyIds)
    ? data.specialtyIds.filter((s) => typeof s === 'string' && SLUG_RE.test(s))
    : [];
  return {
    email: email.toLowerCase(),
    name: data.name || email,
    role,
    specialtyIds,
    canApproveClinicChanges: Boolean(data.canApproveClinicChanges && role === 'medico'),
    active: true,
  };
}

function canAccessSpecialty(user, specialtyId) {
  if (!user || !specialtyId) return false;
  if (user.isAdmin) return true;
  if (!user.isStaff) return false;
  return user.specialtyIds.includes(specialtyId);
}

function canApproveRequest(user, reqData) {
  if (!user || !reqData) return false;
  if (user.isAdmin) return true;
  if (user.role !== 'medico') return false;
  if (reqData.type === 'add_doctor' || reqData.type === 'update_specialty') {
    if (user.canApproveClinicChanges) return true;
    return (
      reqData.type === 'update_specialty' &&
      Array.isArray(reqData.targetSpecialtyIds) &&
      reqData.targetSpecialtyIds.every((id) => user.specialtyIds.includes(id))
    );
  }
  // add_staff / remove_staff: approving doctor must own all target specialtyIds
  if (user.canApproveClinicChanges) return true;
  return (
    Array.isArray(reqData.targetSpecialtyIds) &&
    reqData.targetSpecialtyIds.length > 0 &&
    reqData.targetSpecialtyIds.every((id) => user.specialtyIds.includes(id))
  );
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
    const staffRecord = isAdmin ? null : await getStaffRecord(email, emailVerified);

    req.user = {
      uid: decoded.uid,
      email,
      email_verified: emailVerified,
      name: staffRecord?.name || decoded.name || email,
      isAdmin,
      isStaff: isAdmin || Boolean(staffRecord),
      role: isAdmin ? 'admin' : staffRecord?.role || 'unauthorized',
      specialtyIds: isAdmin ? ['*'] : staffRecord?.specialtyIds || [],
      canApproveClinicChanges: isAdmin || Boolean(staffRecord?.canApproveClinicChanges),
    };
    return next();
  } catch (err) {
    console.error('Auth verification failed:', err?.code || err?.message);
    return res.status(401).json({ error: 'Tu sesión expiró o es inválida. Inicia sesión nuevamente.' });
  }
}

function requireStaff(req, res, next) {
  if (!req.user?.isStaff) {
    return res.status(403).json({
      error: 'Esta cuenta no está autorizada como personal del consultorio. Solicita acceso a un médico o administrador.',
    });
  }
  return next();
}

function requireDoctorOrAdmin(req, res, next) {
  if (!req.user?.isAdmin && req.user?.role !== 'medico') {
    return res.status(403).json({ error: 'Acción reservada para médicos titulares o administrador.' });
  }
  return next();
}

function requireDirectorOrAdmin(req, res, next) {
  if (!req.user?.isAdmin && !req.user?.canApproveClinicChanges) {
    return res.status(403).json({ error: 'Acción reservada al Médico Director o administrador.' });
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Acción reservada únicamente al administrador principal.' });
  }
  return next();
}

async function createAppointmentsTransactional({
  specialtyId,
  date,
  time,
  patientName,
  patientEmail,
  patientPhone,
  reason,
  adminNotes,
  ownerId,
  bookedByRole,
  bookedByEmail,
  bookingChannel,
  initialStatus,
  recurrence,
  occurrences,
  skipConflicts,
  notesAuthor,
}) {
  const specSnap = await db.collection('specialties').doc(specialtyId).get();
  if (!specSnap.exists) {
    const err = new Error('La especialidad seleccionada no existe.');
    err.statusCode = 404;
    throw err;
  }
  const spec = specSnap.data();
  if (!spec.active) {
    const err = new Error('Esta especialidad no está aceptando citas actualmente.');
    err.statusCode = 400;
    throw err;
  }
  const validTimes = generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes);
  if (!validTimes.includes(time)) {
    const err = new Error('El bloque horario seleccionado está fuera del horario de atención.');
    err.statusCode = 400;
    throw err;
  }

  const targetDates = buildOccurrenceDates(date, recurrence, occurrences);
  const nowIso = new Date().toISOString();
  const seriesId = recurrence === 'unica' ? '' : crypto.randomUUID();

  return db.runTransaction(async (tx) => {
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
            : 'Este horario acaba de ser reservado o solicitado. Elige otro bloque disponible.'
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
        ownerId,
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
        needsReschedule: false,
        closureReason: '',
        adminNotes: adminNotes || '',
        notesUpdatedBy: adminNotes ? notesAuthor || '' : '',
        notesUpdatedAt: adminNotes ? nowIso : '',
        bookedByRole,
        bookingChannel,
        bookedByEmail: bookedByEmail || '',
        recurrence: totalCreated > 1 ? recurrence : 'unica',
        seriesId: totalCreated > 1 ? seriesId : '',
        occurrenceIndex: idx + 1,
        occurrenceTotal: totalCreated,
        rescheduledFrom: '',
        googleCalendarEventId: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.set(item.ref, {
        specialtyId: spec.id,
        date: item.date,
        time,
        status: 'booked',
        blockLabel: '',
        updatedAt: nowIso,
      });
      tx.set(appointmentRef, appointmentDoc);
      created.push({ id: appointmentRef.id, ...appointmentDoc });
    });

    return { created, skippedConflicts: conflicts };
  });
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '48kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'citamed',
    version: '3.0.0',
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
    role: req.user.role,
    specialtyIds: req.user.specialtyIds,
    canApproveClinicChanges: req.user.canApproveClinicChanges,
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

// ============================================================
// PUBLIC (NO LOGIN) appointment request endpoint
// ============================================================
app.post('/api/public/appointments', async (req, res) => {
  try {
    const ip =
      String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket?.remoteAddress ||
      'unknown';
    if (!checkPublicRateLimit(ip)) {
      return res.status(429).json({
        error: 'Se alcanzó el límite temporal de solicitudes desde esta conexión. Intenta más tarde o escríbenos por WhatsApp.',
      });
    }

    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const time = sanitizeText(req.body?.time, 5);
    const patientName = sanitizeText(req.body?.patientName, 100);
    const patientPhone = sanitizeText(req.body?.patientPhone, 30);
    const patientEmail = normalizeEmail(req.body?.patientEmail);
    const reason = sanitizeText(req.body?.reason, 300);
    const recurrence = ALLOWED_RECURRENCES.has(req.body?.recurrence) ? req.body.recurrence : 'unica';
    const rawOccurrences = Number(req.body?.occurrences ?? 1);
    const occurrences = recurrence === 'unica' ? 1 : Math.max(2, Math.min(8, Math.floor(rawOccurrences || 2)));

    if (!SLUG_RE.test(specialtyId) || !DATE_RE.test(date) || !TIME_RE.test(time)) {
      return res.status(400).json({ error: 'Especialidad, fecha u hora no válida.' });
    }
    if (date < getClinicTodayIso()) {
      return res.status(400).json({ error: 'No se pueden solicitar citas en fechas pasadas.' });
    }
    if (patientName.length < 2) {
      return res.status(400).json({ error: 'Ingresa tu nombre completo.' });
    }
    if (patientPhone.length < 6 && !patientEmail) {
      return res.status(400).json({ error: 'Ingresa tu teléfono o WhatsApp para enviarte la confirmación.' });
    }
    if (patientEmail && !EMAIL_RE.test(patientEmail)) {
      return res.status(400).json({ error: 'El correo electrónico ingresado no es válido.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Indica brevemente el motivo de la consulta.' });
    }

    const txResult = await createAppointmentsTransactional({
      specialtyId,
      date,
      time,
      patientName,
      patientEmail,
      patientPhone,
      reason,
      adminNotes: '',
      ownerId: 'public:web',
      bookedByRole: 'paciente',
      bookedByEmail: patientEmail,
      bookingChannel: 'web',
      initialStatus: 'pendiente',
      recurrence,
      occurrences,
      skipConflicts: false,
      notesAuthor: '',
    });

    const primary = txResult.created[0];
    return res.status(201).json({
      request: {
        id: primary.id,
        specialtyName: primary.specialtyName,
        doctorName: primary.doctorName,
        date: primary.date,
        time: primary.time,
        status: primary.status,
        occurrenceTotal: primary.occurrenceTotal,
      },
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ error: err.message, conflicts: err.conflicts || [] });
    }
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Public appointment error:', err);
    return res.status(500).json({ error: 'No fue posible registrar tu solicitud. Intenta por WhatsApp o llamada.' });
  }
});

// ============================================================
// STAFF / DOCTOR / ADMIN appointment endpoints
// ============================================================
app.post('/api/appointments', requireAuth, requireStaff, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    if (!canAccessSpecialty(req.user, specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para agendar en esta especialidad.' });
    }

    const date = sanitizeText(req.body?.date, 10);
    const time = sanitizeText(req.body?.time, 5);
    const patientName = sanitizeText(req.body?.patientName, 100);
    const patientEmail = normalizeEmail(req.body?.patientEmail);
    const patientPhone = sanitizeText(req.body?.patientPhone, 30);
    const reason = sanitizeText(req.body?.reason, 300);
    const adminNotes = sanitizeText(req.body?.adminNotes, 400);
    const bookingChannel = ALLOWED_CHANNELS.has(req.body?.bookingChannel) ? req.body.bookingChannel : 'llamada';
    const recurrence = ALLOWED_RECURRENCES.has(req.body?.recurrence) ? req.body.recurrence : 'unica';
    const rawOccurrences = Number(req.body?.occurrences ?? 1);
    const occurrences = recurrence === 'unica' ? 1 : Math.max(2, Math.min(12, Math.floor(rawOccurrences || 2)));
    const skipConflicts = Boolean(req.body?.skipConflicts);

    if (!SLUG_RE.test(specialtyId) || !DATE_RE.test(date) || !TIME_RE.test(time)) {
      return res.status(400).json({ error: 'Especialidad, fecha u hora no válida.' });
    }
    if (date < getClinicTodayIso()) {
      return res.status(400).json({ error: 'No se pueden agendar citas en fechas pasadas.' });
    }
    if (patientName.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre completo del paciente.' });
    }
    if (patientEmail && !EMAIL_RE.test(patientEmail)) {
      return res.status(400).json({ error: 'El correo electrónico ingresado no es válido (puedes dejarlo vacío).' });
    }
    if (!patientEmail && patientPhone.length < 6) {
      return res.status(400).json({ error: 'Ingresa al menos un teléfono o correo del paciente.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Indica brevemente el motivo de la consulta.' });
    }

    const bookedByRole = req.user.role === 'medico' ? 'medico' : 'recepcion';
    const txResult = await createAppointmentsTransactional({
      specialtyId,
      date,
      time,
      patientName,
      patientEmail,
      patientPhone,
      reason,
      adminNotes,
      ownerId: `recepcion:${req.user.uid}`,
      bookedByRole,
      bookedByEmail: req.user.email,
      bookingChannel,
      initialStatus: 'confirmada',
      recurrence,
      occurrences,
      skipConflicts,
      notesAuthor: `${req.user.name} (${req.user.role === 'medico' ? 'Médico' : 'Recepción'})`,
    });

    return res.status(201).json({
      appointment: txResult.created[0],
      appointments: txResult.created,
      skippedConflicts: txResult.skippedConflicts,
    });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ error: err.message, conflicts: err.conflicts || [] });
    }
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Create appointment error:', err);
    return res.status(500).json({ error: 'Ocurrió un problema al guardar la cita.' });
  }
});

// Autocomplete patients from existing appointments (ZERO duplication, strictly scoped to user's specialtyIds)
app.get('/api/admin/patients', requireAuth, requireStaff, async (req, res) => {
  try {
    const q = sanitizeText(req.query?.q, 60).toLowerCase();
    if (q.length < 2) {
      return res.json({ patients: [] });
    }

    let snap;
    if (req.user.isAdmin) {
      snap = await db.collection('appointments').orderBy('createdAt', 'desc').limit(120).get();
    } else if (req.user.specialtyIds.length === 0) {
      return res.json({ patients: [] });
    } else {
      const ids = req.user.specialtyIds.slice(0, 10);
      snap = await db.collection('appointments').where('specialtyId', 'in', ids).limit(120).get();
    }

    const sortedDocs = [...snap.docs].sort((a, b) =>
      String(b.data().createdAt || '').localeCompare(String(a.data().createdAt || ''))
    );

    const byKey = new Map();
    for (const docSnap of sortedDocs) {
      const d = docSnap.data();
      const name = String(d.patientName || '');
      const phone = String(d.patientPhone || '');
      const email = String(d.patientEmail || '');
      const hay = `${name} ${phone} ${email}`.toLowerCase();
      if (!hay.includes(q)) continue;
      const key = `${phone.replace(/\D/g, '')}|${email.toLowerCase()}|${name.toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          patientName: name,
          patientPhone: phone,
          patientEmail: email,
          lastVisitDate: d.date || '',
          lastSpecialtyName: d.specialtyName || '',
        });
      }
      if (byKey.size >= 12) break;
    }

    return res.json({ patients: [...byKey.values()] });
  } catch (err) {
    console.error('Patient autocomplete error:', err);
    return res.status(500).json({ error: 'No se pudo buscar pacientes previos.' });
  }
});

// Reschedule single appointment or future occurrences in a series (atomic swap)
app.patch('/api/appointments/:id/reschedule', requireAuth, requireStaff, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const newDate = sanitizeText(req.body?.date, 10);
    const newTime = sanitizeText(req.body?.time, 5);
    const requestedSpecialtyId = req.body?.specialtyId ? sanitizeText(req.body.specialtyId, 50) : '';
    const scope = req.body?.scope === 'series' ? 'series' : 'single';

    if (!appointmentId || !DATE_RE.test(newDate) || !TIME_RE.test(newTime)) {
      return res.status(400).json({ error: 'Datos de reagendamiento no válidos.' });
    }
    if (newDate < getClinicTodayIso()) {
      return res.status(400).json({ error: 'No se puede reagendar hacia una fecha pasada.' });
    }

    const appointmentRef = db.collection('appointments').doc(appointmentId);
    const initialSnap = await appointmentRef.get();
    if (!initialSnap.exists) {
      return res.status(404).json({ error: 'Cita no encontrada.' });
    }
    const baseAppt = initialSnap.data();

    if (!canAccessSpecialty(req.user, baseAppt.specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para mover citas de este médico.' });
    }

    const targetSpecialtyId = requestedSpecialtyId || baseAppt.specialtyId;
    if (!SLUG_RE.test(targetSpecialtyId) || !canAccessSpecialty(req.user, targetSpecialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para mover citas hacia esa especialidad.' });
    }
    if (baseAppt.status === 'completada' || baseAppt.status === 'cancelada') {
      return res.status(400).json({ error: 'No se puede reagendar una cita completada o cancelada.' });
    }

    const specSnap = await db.collection('specialties').doc(targetSpecialtyId).get();
    if (!specSnap.exists) {
      return res.status(404).json({ error: 'Especialidad destino no encontrada.' });
    }
    const spec = specSnap.data();
    const validTimes = generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes);
    if (!validTimes.includes(newTime)) {
      return res.status(400).json({ error: 'La hora destino está fuera del horario de atención.' });
    }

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
            canAccessSpecialty(req.user, data.specialtyId) &&
            data.status !== 'cancelada' &&
            data.status !== 'completada' &&
            data.date >= baseAppt.date
          );
        })
        .sort((a, b) => a.data().date.localeCompare(b.data().date))
        .map((d) => d.id);
      if (!targetDocIds.includes(appointmentId)) targetDocIds.unshift(appointmentId);
    }

    const dayDelta = diffDaysIso(baseAppt.date, newDate);
    const nowIso = new Date().toISOString();

    const updatedList = await db.runTransaction(async (tx) => {
      const apptRefs = targetDocIds.map((id) => db.collection('appointments').doc(id));
      const apptSnaps = await Promise.all(apptRefs.map((r) => tx.get(r)));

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
          conflicts.push({ date: s.date, time: newTime, status: snap.data()?.status || 'booked' });
        }
      });

      if (conflicts.length > 0) {
        const err = new Error(
          conflicts.length === 1
            ? conflicts[0].status === 'blocked'
              ? `El bloque ${conflicts[0].date} ${conflicts[0].time} está bloqueado.`
              : `El bloque ${conflicts[0].date} ${conflicts[0].time} ya está ocupado.`
            : `No se puede mover la serie: ${conflicts.length} fecha(s) destino están ocupadas o bloqueadas.`
        );
        err.statusCode = 409;
        err.conflicts = conflicts;
        throw err;
      }

      moves.forEach((m, idx) => {
        const oldSnap = oldSlotSnaps[idx];
        if (!seenNewIds.has(m.oldData.slotId) && oldSnap.exists && oldSnap.data()?.status === 'booked') {
          const oldSlotData = oldSnap.data() || {};
          const wasEmergencyClosed = Boolean(oldSlotData.closedByEmergency || m.oldData.needsReschedule);
          if (wasEmergencyClosed) {
            tx.set(m.oldSlotRef, {
              specialtyId: m.oldData.specialtyId,
              date: m.oldData.date,
              time: m.oldData.time,
              status: 'blocked',
              blockLabel: oldSlotData.blockLabel || m.oldData.closureReason || 'Agenda cerrada por fuerza mayor',
              updatedAt: nowIso,
            });
          } else {
            tx.delete(m.oldSlotRef);
          }
        }
      });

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

        const patch = {
          specialtyId: spec.id,
          specialtyName: spec.name,
          doctorName: spec.doctorName,
          date: m.movedDate,
          time: newTime,
          slotId: m.newSlotId,
          needsReschedule: false,
          closureReason: '',
          rescheduledFrom: `${m.oldData.date} ${m.oldData.time}`,
          updatedAt: nowIso,
        };
        tx.update(m.ref, patch);
        results.push({ id: m.id, ...m.oldData, ...patch });
      }
      return results;
    });

    return res.json({
      appointment: updatedList.find((a) => a.id === appointmentId) || updatedList[0],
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
app.patch('/api/appointments/:id/calendar-link', requireAuth, requireStaff, async (req, res) => {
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
    if (!canAccessSpecialty(req.user, appt.specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para actualizar esta cita.' });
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
        if (canAccessSpecialty(req.user, docSnap.data().specialtyId)) {
          batch.update(docSnap.ref, { googleCalendarEventId: eventId, updatedAt: nowIso });
        }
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

// Status & shared clinical/reception notes update (with author attribution)
app.patch('/api/admin/appointments/:id', requireAuth, requireStaff, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    const nextStatus = req.body?.status !== undefined ? sanitizeText(req.body.status, 20) : undefined;
    const nextNotes = req.body?.adminNotes !== undefined ? sanitizeText(req.body.adminNotes, 400) : undefined;

    if (!appointmentId) {
      return res.status(400).json({ error: 'Identificador de cita inválido.' });
    }
    if (nextStatus !== undefined && !ALLOWED_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Estado de cita no permitido.' });
    }

    const appointmentRef = db.collection('appointments').doc(appointmentId);
    const nowIso = new Date().toISOString();
    const authorLabel = `${req.user.name} (${req.user.role === 'medico' ? 'Médico' : req.user.isAdmin ? 'Admin' : 'Recepción'})`;

    const updated = await db.runTransaction(async (tx) => {
      const apptSnap = await tx.get(appointmentRef);
      if (!apptSnap.exists) {
        const err = new Error('Cita no encontrada.');
        err.statusCode = 404;
        throw err;
      }
      const appt = apptSnap.data();
      if (!canAccessSpecialty(req.user, appt.specialtyId)) {
        const err = new Error('No tienes permiso para modificar citas de este médico.');
        err.statusCode = 403;
        throw err;
      }

      const targetStatus = nextStatus ?? appt.status;
      const targetNotes = nextNotes !== undefined ? nextNotes : appt.adminNotes ?? '';
      const slotRef = db.collection('slotAvailability').doc(appt.slotId);
      const slotSnap = await tx.get(slotRef);

      if (appt.status !== 'cancelada' && targetStatus === 'cancelada') {
        if (slotSnap.exists && slotSnap.data()?.status === 'booked') {
          const slotData = slotSnap.data() || {};
          const wasEmergencyClosed = Boolean(slotData.closedByEmergency || appt.needsReschedule);
          if (wasEmergencyClosed) {
            tx.set(slotRef, {
              specialtyId: appt.specialtyId,
              date: appt.date,
              time: appt.time,
              status: 'blocked',
              blockLabel: slotData.blockLabel || appt.closureReason || 'Agenda cerrada por fuerza mayor',
              updatedAt: nowIso,
            });
          } else {
            tx.delete(slotRef);
          }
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

      const patch = {
        status: targetStatus,
        adminNotes: targetNotes,
        updatedAt: nowIso,
      };
      if (nextNotes !== undefined) {
        patch.notesUpdatedBy = authorLabel;
        patch.notesUpdatedAt = nowIso;
      }
      if (targetStatus === 'confirmada' || targetStatus === 'completada' || targetStatus === 'cancelada') {
        patch.needsReschedule = false;
        patch.closureReason = '';
      }

      tx.update(appointmentRef, patch);
      return { id: apptSnap.id, ...appt, ...patch };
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

// Emergency / Unexpected day closure for a doctor
app.post('/api/admin/close-day', requireAuth, requireStaff, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const range = ['all', 'morning', 'afternoon'].includes(req.body?.range) ? req.body.range : 'all';
    const action = req.body?.action === 'cancel' ? 'cancel' : 'reschedule';
    const blockLabel =
      sanitizeText(req.body?.blockLabel || 'Agenda cerrada por fuerza mayor', 80) ||
      'Agenda cerrada por fuerza mayor';

    if (!SLUG_RE.test(specialtyId) || !DATE_RE.test(date)) {
      return res.status(400).json({ error: 'Especialidad o fecha no válida.' });
    }
    if (date < getClinicTodayIso()) {
      return res.status(400).json({ error: 'No se puede cerrar una fecha pasada.' });
    }
    if (!canAccessSpecialty(req.user, specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para cerrar la agenda de este médico.' });
    }

    const specSnap = await db.collection('specialties').doc(specialtyId).get();
    if (!specSnap.exists) {
      return res.status(404).json({ error: 'Especialidad no encontrada.' });
    }
    const spec = specSnap.data();
    const targetTimes = generateValidTimes(spec.startHour, spec.endHour, spec.durationMinutes).filter((t) => {
      const hour = Number(t.split(':')[0]);
      if (range === 'morning') return hour < 12;
      if (range === 'afternoon') return hour >= 12;
      return true;
    });

    const apptsQuery = db
      .collection('appointments')
      .where('specialtyId', '==', specialtyId)
      .where('date', '==', date)
      .limit(100);

    const nowIso = new Date().toISOString();
    const affected = [];

    await db.runTransaction(async (tx) => {
      affected.length = 0;
      const slotRefs = targetTimes.map((time) => ({
        time,
        slotId: buildSlotId(specialtyId, date, time),
        ref: db.collection('slotAvailability').doc(buildSlotId(specialtyId, date, time)),
      }));
      const [apptsSnap, slotSnaps] = await Promise.all([
        tx.get(apptsQuery),
        Promise.all(slotRefs.map((item) => tx.get(item.ref))),
      ]);
      const apptDocsToUpdate = apptsSnap.docs.filter((docSnap) => {
        const d = docSnap.data();
        if (d.status === 'cancelada' || d.status === 'completada') return false;
        return targetTimes.includes(d.time);
      });

      // Mark all target slots as blocked (or preserve booked with closedByEmergency flag when rescheduling)
      slotRefs.forEach((item, idx) => {
        const existing = slotSnaps[idx];
        const hasActiveBooking = apptDocsToUpdate.some((d) => d.data().slotId === item.slotId);
        if (action === 'cancel' || !hasActiveBooking) {
          tx.set(item.ref, {
            specialtyId,
            date,
            time: item.time,
            status: 'blocked',
            blockLabel,
            updatedAt: nowIso,
          });
        } else if (!existing.exists) {
          tx.set(item.ref, {
            specialtyId,
            date,
            time: item.time,
            status: 'blocked',
            blockLabel,
            updatedAt: nowIso,
          });
        } else {
          tx.set(item.ref, {
            ...existing.data(),
            closedByEmergency: true,
            blockLabel,
            updatedAt: nowIso,
          });
        }
      });

      for (const docSnap of apptDocsToUpdate) {
        const data = docSnap.data();
        if (action === 'cancel') {
          tx.update(docSnap.ref, {
            status: 'cancelada',
            needsReschedule: false,
            closureReason: blockLabel,
            updatedAt: nowIso,
          });
          affected.push({ id: docSnap.id, ...data, status: 'cancelada', closureReason: blockLabel });
        } else {
          tx.update(docSnap.ref, {
            needsReschedule: true,
            closureReason: blockLabel,
            updatedAt: nowIso,
          });
          affected.push({ id: docSnap.id, ...data, needsReschedule: true, closureReason: blockLabel });
        }
      }
    });

    affected.sort((a, b) => a.time.localeCompare(b.time));
    return res.json({
      ok: true,
      blockedSlots: targetTimes.length,
      action,
      blockLabel,
      affected,
    });
  } catch (err) {
    console.error('Close day error:', err);
    return res.status(500).json({ error: 'No se pudo cerrar el día por imprevisto.' });
  }
});

// Block/unblock individual slots (scoped to user's specialtyIds)
app.post('/api/admin/blocks', requireAuth, requireStaff, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const blockLabel = sanitizeText(req.body?.blockLabel || 'Horario bloqueado', 80) || 'Horario bloqueado';
    const rawTimes = Array.isArray(req.body?.times) ? req.body.times : [];

    if (!SLUG_RE.test(specialtyId) || !DATE_RE.test(date)) {
      return res.status(400).json({ error: 'Especialidad o fecha no válida.' });
    }
    if (date < getClinicTodayIso()) {
      return res.status(400).json({ error: 'No se pueden bloquear horarios en fechas pasadas.' });
    }
    if (!canAccessSpecialty(req.user, specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para bloquear horarios de este médico.' });
    }
    const uniqueTimes = [...new Set(rawTimes.map((t) => sanitizeText(t, 5)).filter((t) => TIME_RE.test(t)))];
    if (uniqueTimes.length === 0 || uniqueTimes.length > 24) {
      return res.status(400).json({ error: 'Selecciona entre 1 y 24 bloques horarios.' });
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
        error: 'El bloque ya tiene una cita reservada. Usa "Cerrar día por imprevisto" o reagenda primero.',
      });
    }

    return res.status(201).json({ ok: true, ...result });
  } catch (err) {
    console.error('Block slots error:', err);
    return res.status(500).json({ error: 'No se pudo bloquear el horario.' });
  }
});

app.delete('/api/admin/blocks/:slotId', requireAuth, requireStaff, async (req, res) => {
  try {
    const slotId = sanitizeText(req.params.slotId, 80);
    if (!SLOT_ID_RE.test(slotId)) {
      return res.status(400).json({ error: 'Identificador de bloque inválido.' });
    }
    const specialtyId = slotId.split('_')[0];
    if (!canAccessSpecialty(req.user, specialtyId)) {
      return res.status(403).json({ error: 'No tienes permiso para liberar bloques de este médico.' });
    }

    const slotRef = db.collection('slotAvailability').doc(slotId);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(slotRef);
      if (!snap.exists) return;
      if (snap.data()?.status !== 'blocked') {
        const err = new Error('Este bloque corresponde a una cita reservada.');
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

// ============================================================
// SPECIALTIES / DOCTORS catalog management (forward-only schedule edits)
// ============================================================
app.post('/api/admin/specialties', requireAuth, requireDirectorOrAdmin, async (req, res) => {
  try {
    const name = sanitizeText(req.body?.name, 80);
    const doctorName = sanitizeText(req.body?.doctorName, 80);
    const doctorEmail = normalizeEmail(req.body?.doctorEmail);
    const description = sanitizeText(req.body?.description || `Consulta médica de ${name}.`, 240);
    const durationMinutes = Math.max(10, Math.min(120, Number(req.body?.durationMinutes) || 30));
    const startHour = Math.max(0, Math.min(23, Number(req.body?.startHour) || 8));
    const endHour = Math.max(startHour + 1, Math.min(24, Number(req.body?.endHour) || 17));
    const rawId = sanitizeText(req.body?.id, 50) || slugifySpecialty(name);

    if (!name || !doctorName || !SLUG_RE.test(rawId)) {
      return res.status(400).json({ error: 'Ingresa nombre de especialidad y médico válidos.' });
    }
    if (doctorEmail && !EMAIL_RE.test(doctorEmail)) {
      return res.status(400).json({ error: 'El correo del médico no es válido.' });
    }

    const ref = db.collection('specialties').doc(rawId);
    const existing = await ref.get();
    if (existing.exists) {
      return res.status(409).json({ error: 'Ya existe una especialidad con ese identificador.' });
    }

    const allSnap = await db.collection('specialties').limit(40).get();
    const specDoc = {
      id: rawId,
      name,
      doctorName,
      doctorEmail,
      description,
      durationMinutes,
      startHour,
      endHour,
      active: true,
      displayOrder: allSnap.size + 1,
    };

    const batch = db.batch();
    batch.set(ref, specDoc);

    // If doctor email provided, automatically grant 'medico' role scoped to this new specialty
    if (doctorEmail) {
      const staffRef = db.collection('staff').doc(doctorEmail);
      const staffSnap = await staffRef.get();
      const nowIso = new Date().toISOString();
      if (staffSnap.exists) {
        batch.update(staffRef, {
          specialtyIds: FieldValue.arrayUnion(rawId),
          active: true,
          updatedAt: nowIso,
        });
      } else {
        batch.set(staffRef, {
          email: doctorEmail,
          name: doctorName,
          role: 'medico',
          specialtyIds: [rawId],
          canApproveClinicChanges: false,
          active: true,
          addedBy: req.user.email,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    await batch.commit();
    return res.status(201).json({ specialty: specDoc });
  } catch (err) {
    console.error('Create specialty error:', err);
    return res.status(500).json({ error: 'No se pudo crear la especialidad.' });
  }
});

app.patch('/api/admin/specialties/:id', requireAuth, requireDoctorOrAdmin, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.params.id, 50);
    if (!SLUG_RE.test(specialtyId)) {
      return res.status(400).json({ error: 'Especialidad inválida.' });
    }
    if (!req.user.isAdmin && !req.user.canApproveClinicChanges && !req.user.specialtyIds.includes(specialtyId)) {
      return res.status(403).json({ error: 'Solo puedes editar el horario de tu propia especialidad.' });
    }

    const ref = db.collection('specialties').doc(specialtyId);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Especialidad no encontrada.' });
    }
    const current = snap.data();

    const rawStart = req.body?.startHour !== undefined ? Number(req.body.startHour) : current.startHour;
    const rawEnd = req.body?.endHour !== undefined ? Number(req.body.endHour) : current.endHour;
    const rawDuration =
      req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : current.durationMinutes;

    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || !Number.isFinite(rawDuration)) {
      return res.status(400).json({ error: 'Los valores de horario y duración deben ser numéricos.' });
    }

    const startHour = Math.max(0, Math.min(23, Math.floor(rawStart)));
    const endHour = Math.max(startHour + 1, Math.min(24, Math.floor(rawEnd)));
    const durationMinutes = Math.max(10, Math.min(120, Math.floor(rawDuration)));
    const doctorName = req.body?.doctorName ? sanitizeText(req.body.doctorName, 80) : current.doctorName;
    const doctorEmail =
      req.body?.doctorEmail !== undefined ? normalizeEmail(req.body.doctorEmail) : current.doctorEmail || '';
    if (doctorEmail && !EMAIL_RE.test(doctorEmail)) {
      return res.status(400).json({ error: 'El correo del médico no es válido.' });
    }
    const description =
      req.body?.description !== undefined ? sanitizeText(req.body.description, 240) : current.description;

    const patch = { startHour, endHour, durationMinutes, doctorName, doctorEmail, description };
    await ref.update(patch);

    // Check forward-only warning: count active future appointments outside the new valid times
    const todayIso = new Date().toISOString().slice(0, 10);
    const validTimes = new Set(generateValidTimes(startHour, endHour, durationMinutes));
    const futureSnap = await db
      .collection('appointments')
      .where('specialtyId', '==', specialtyId)
      .where('date', '>=', todayIso)
      .limit(100)
      .get();

    const outOfRangeCount = futureSnap.docs.filter((d) => {
      const data = d.data();
      return data.status !== 'cancelada' && data.status !== 'completada' && !validTimes.has(data.time);
    }).length;

    return res.json({
      specialty: { ...current, ...patch },
      warning:
        outOfRangeCount > 0
          ? `Horario actualizado hacia adelante. Hay ${outOfRangeCount} cita(s) futura(s) ya agendada(s) fuera del nuevo horario que no fueron borradas.`
          : null,
    });
  } catch (err) {
    console.error('Update specialty error:', err);
    return res.status(500).json({ error: 'No se pudo actualizar la especialidad.' });
  }
});

// ============================================================
// TEAM / STAFF management (Doctor owns own secretaries; Director/Admin manages all)
// ============================================================
app.get('/api/admin/staff', requireAuth, requireStaff, async (req, res) => {
  try {
    const snap = await db.collection('staff').limit(50).get();
    let staff = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!req.user.isAdmin && !req.user.canApproveClinicChanges) {
      staff = staff.filter((m) => {
        if (m.email === req.user.email) return true;
        const memberSpecs = Array.isArray(m.specialtyIds) ? m.specialtyIds : [];
        return memberSpecs.some((id) => req.user.specialtyIds.includes(id));
      });
    }
    staff.sort((a, b) => (a.email || '').localeCompare(b.email || ''));
    return res.json({ staff });
  } catch (err) {
    console.error('List staff error:', err);
    return res.status(500).json({ error: 'No se pudo cargar el equipo autorizado.' });
  }
});

app.post('/api/admin/staff', requireAuth, requireDoctorOrAdmin, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const name = sanitizeText(req.body?.name, 100);
    const role = ALLOWED_STAFF_ROLES.has(req.body?.role) ? req.body.role : 'recepcion';
    const specialtyIds = normalizeSpecialtyIds(req.body?.specialtyIds);
    const canApproveClinicChanges =
      (req.user.isAdmin || req.user.canApproveClinicChanges) && role === 'medico'
        ? Boolean(req.body?.canApproveClinicChanges)
        : false;

    if (!email || !EMAIL_RE.test(email) || email === ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Ingresa un correo de Google válido.' });
    }
    if (name.length < 2) {
      return res.status(400).json({ error: 'Ingresa el nombre completo.' });
    }
    if (specialtyIds.length === 0) {
      return res.status(400).json({ error: 'Selecciona al menos una especialidad/médico asignado.' });
    }

    // Doctor (non-director) can only add secretaries to their own specialties
    if (!req.user.isAdmin && !req.user.canApproveClinicChanges) {
      if (role !== 'recepcion' || !specialtyIds.every((id) => req.user.specialtyIds.includes(id))) {
        return res.status(403).json({
          error: 'Como médico solo puedes asignar secretarias a tu propia agenda. Para nuevos doctores envía una solicitud al Médico Director.',
        });
      }
    }

    const ref = db.collection('staff').doc(email);
    const existing = await ref.get();
    const nowIso = new Date().toISOString();

    let staffDoc;
    if (existing.exists) {
      const prev = existing.data();
      const mergedIds = [...new Set([...(Array.isArray(prev.specialtyIds) ? prev.specialtyIds : []), ...specialtyIds])];
      staffDoc = {
        ...prev,
        email,
        name: req.user.isAdmin || req.user.canApproveClinicChanges ? name || prev.name : prev.name || name,
        role: req.user.isAdmin || req.user.canApproveClinicChanges ? role : prev.role,
        specialtyIds: mergedIds,
        canApproveClinicChanges:
          req.user.isAdmin || req.user.canApproveClinicChanges
            ? canApproveClinicChanges
            : Boolean(prev.canApproveClinicChanges),
        active: true,
        updatedAt: nowIso,
      };
      await ref.set(staffDoc);
    } else {
      staffDoc = {
        email,
        name,
        role,
        specialtyIds,
        canApproveClinicChanges,
        active: true,
        addedBy: req.user.email,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await ref.set(staffDoc);
    }

    return res.status(201).json({ member: { id: email, ...staffDoc } });
  } catch (err) {
    console.error('Add staff error:', err);
    return res.status(500).json({ error: 'No se pudo guardar al integrante del equipo.' });
  }
});

// Remove staff (or unlink a shared secretary ONLY from the specified specialtyId!)
app.delete('/api/admin/staff/:email', requireAuth, requireDoctorOrAdmin, async (req, res) => {
  try {
    const email = normalizeEmail(decodeURIComponent(req.params.email || ''));
    const unlinkSpecialtyId = sanitizeText(req.query?.specialtyId, 50);

    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Correo electrónico no válido.' });
    }
    if (email === req.user.email) {
      return res.status(400).json({ error: 'No puedes revocar tu propio acceso desde aquí.' });
    }
    const ref = db.collection('staff').doc(email);
    const snap = await ref.get();
    if (!snap.exists) {
      return res.json({ ok: true, email, removedCompletely: true });
    }
    const data = snap.data();
    const currentSpecs = Array.isArray(data.specialtyIds) ? data.specialtyIds : [];

    // If a doctor (non-director) removes a secretary, ONLY unlink their own specialtyIds!
    if (!req.user.isAdmin && !req.user.canApproveClinicChanges) {
      if (data.role !== 'recepcion') {
        return res.status(403).json({ error: 'Solo el Médico Director o administrador puede dar de baja a otro médico.' });
      }
      const specsToRemove = unlinkSpecialtyId
        ? [unlinkSpecialtyId].filter((id) => req.user.specialtyIds.includes(id))
        : req.user.specialtyIds;
      const remaining = currentSpecs.filter((id) => !specsToRemove.includes(id));

      if (remaining.length > 0) {
        await ref.update({ specialtyIds: remaining, updatedAt: new Date().toISOString() });
        return res.json({ ok: true, email, removedCompletely: false, remainingSpecialtyIds: remaining });
      }
      await ref.delete();
      return res.json({ ok: true, email, removedCompletely: true });
    }

    // Admin/Director can either unlink one specialty or remove completely
    if (unlinkSpecialtyId && SLUG_RE.test(unlinkSpecialtyId)) {
      const remaining = currentSpecs.filter((id) => id !== unlinkSpecialtyId);
      if (remaining.length > 0) {
        await ref.update({ specialtyIds: remaining, updatedAt: new Date().toISOString() });
        return res.json({ ok: true, email, removedCompletely: false, remainingSpecialtyIds: remaining });
      }
    }

    await ref.delete();
    return res.json({ ok: true, email, removedCompletely: true });
  } catch (err) {
    console.error('Delete staff error:', err);
    return res.status(500).json({ error: 'No se pudo actualizar el acceso del integrante.' });
  }
});

// ============================================================
// AUTONOMOUS TEAM APPROVAL WORKFLOW (/api/team/requests)
// ============================================================
app.get('/api/team/requests', requireAuth, requireStaff, async (req, res) => {
  try {
    const snap = await db.collection('accessRequests').limit(40).get();
    let requests = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (!req.user.isAdmin) {
      requests = requests.filter(
        (r) =>
          r.requestedByEmail === req.user.email ||
          canApproveRequest(req.user, r)
      );
    }
    requests.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return res.json({ requests });
  } catch (err) {
    console.error('List access requests error:', err);
    return res.status(500).json({ error: 'No se pudieron cargar las solicitudes de equipo.' });
  }
});

app.post('/api/team/requests', requireAuth, requireStaff, async (req, res) => {
  try {
    const type = sanitizeText(req.body?.type, 30);
    const reason = sanitizeText(req.body?.reason, 300);
    if (!ALLOWED_REQUEST_TYPES.has(type)) {
      return res.status(400).json({ error: 'Tipo de solicitud inválido.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Describe brevemente el motivo del cambio para que el médico pueda aprobarlo.' });
    }

    const targetEmail = normalizeEmail(req.body?.targetEmail);
    const targetName = sanitizeText(req.body?.targetName, 100);
    const targetRole = ALLOWED_STAFF_ROLES.has(req.body?.targetRole) ? req.body.targetRole : 'recepcion';
    let targetSpecialtyIds = normalizeSpecialtyIds(req.body?.targetSpecialtyIds);
    let specialtyPayload = null;

    if (type === 'add_staff' || type === 'remove_staff') {
      if (!targetEmail || !EMAIL_RE.test(targetEmail)) {
        return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
      }
      if (targetSpecialtyIds.length === 0) {
        return res.status(400).json({ error: 'Selecciona al menos una especialidad afectada.' });
      }
      if (!req.user.isAdmin && !targetSpecialtyIds.every((id) => req.user.specialtyIds.includes(id))) {
        return res.status(403).json({ error: 'Solo puedes proponer cambios sobre tus especialidades asignadas.' });
      }
    }

    if (type === 'add_doctor') {
      const sName = sanitizeText(req.body?.specialtyPayload?.name, 80);
      const dName = sanitizeText(req.body?.specialtyPayload?.doctorName || targetName, 80);
      const startHour = Math.max(0, Math.min(23, Number(req.body?.specialtyPayload?.startHour) || 8));
      const endHour = Math.max(startHour + 1, Math.min(24, Number(req.body?.specialtyPayload?.endHour) || 17));
      const durationMinutes = Math.max(10, Math.min(120, Number(req.body?.specialtyPayload?.durationMinutes) || 30));
      const sId = slugifySpecialty(sName);
      if (!sName || !dName || !SLUG_RE.test(sId)) {
        return res.status(400).json({ error: 'Indica nombre del nuevo doctor y su especialidad.' });
      }
      if (targetEmail && !EMAIL_RE.test(targetEmail)) {
        return res.status(400).json({ error: 'El correo del nuevo doctor no es válido.' });
      }
      targetSpecialtyIds = [sId];
      specialtyPayload = {
        id: sId,
        name: sName,
        doctorName: dName,
        doctorEmail: targetEmail,
        description: sanitizeText(req.body?.specialtyPayload?.description || `Consulta de ${sName}.`, 240),
        startHour,
        endHour,
        durationMinutes,
      };
    }

    if (type === 'update_specialty') {
      if (targetSpecialtyIds.length !== 1) {
        return res.status(400).json({ error: 'Selecciona exactamente una especialidad para actualizar.' });
      }
      const targetSpecId = targetSpecialtyIds[0];
      if (!req.user.isAdmin && !req.user.canApproveClinicChanges && !req.user.specialtyIds.includes(targetSpecId)) {
        return res.status(403).json({ error: 'Solo puedes proponer cambios de horario sobre tus especialidades asignadas.' });
      }
      const rawStart = Number(req.body?.specialtyPayload?.startHour);
      const rawEnd = Number(req.body?.specialtyPayload?.endHour);
      const rawDuration = Number(req.body?.specialtyPayload?.durationMinutes);
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || !Number.isFinite(rawDuration)) {
        return res.status(400).json({ error: 'Indica un horario y duración numéricos válidos.' });
      }
      const startHour = Math.max(0, Math.min(23, Math.floor(rawStart)));
      const endHour = Math.max(startHour + 1, Math.min(24, Math.floor(rawEnd)));
      const durationMinutes = Math.max(10, Math.min(120, Math.floor(rawDuration)));
      specialtyPayload = {
        id: targetSpecId,
        startHour,
        endHour,
        durationMinutes,
      };
    }

    const requestDoc = {
      type,
      status: 'pendiente',
      requestedByEmail: req.user.email,
      requestedByName: req.user.name,
      requestedByRole: req.user.isAdmin ? 'admin' : req.user.role,
      targetEmail,
      targetName: targetName || specialtyPayload?.doctorName || '',
      targetRole: type === 'add_doctor' ? 'medico' : targetRole,
      targetSpecialtyIds,
      specialtyPayload,
      reason,
      reviewedByEmail: '',
      reviewedAt: '',
      createdAt: new Date().toISOString(),
    };

    const ref = await db.collection('accessRequests').add(requestDoc);
    return res.status(201).json({ request: { id: ref.id, ...requestDoc } });
  } catch (err) {
    console.error('Create access request error:', err);
    return res.status(500).json({ error: 'No se pudo enviar la solicitud de aprobación.' });
  }
});

app.post('/api/team/requests/:id/decision', requireAuth, requireDoctorOrAdmin, async (req, res) => {
  try {
    const requestId = sanitizeText(req.params.id, 128);
    const rawDecision = req.body?.decision;
    if (rawDecision !== 'approve' && rawDecision !== 'reject') {
      return res.status(400).json({ error: 'Decisión inválida. Usa "approve" o "reject".' });
    }
    const decision = rawDecision;
    const ref = db.collection('accessRequests').doc(requestId);
    const nowIso = new Date().toISOString();
    const newStatus = decision === 'approve' ? 'aprobada' : 'rechazada';

    const updatedRequest = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        const err = new Error('Solicitud no encontrada.');
        err.statusCode = 404;
        throw err;
      }
      const reqData = snap.data();
      if (reqData.status !== 'pendiente') {
        const err = new Error('Esta solicitud ya fue revisada.');
        err.statusCode = 400;
        throw err;
      }
      if (!canApproveRequest(req.user, reqData)) {
        const err = new Error(
          'No tienes autoridad para aprobar esta solicitud (se requiere el médico titular afectado o el Médico Director).'
        );
        err.statusCode = 403;
        throw err;
      }

      if (decision === 'approve') {
        if (reqData.type === 'add_staff') {
          const staffRef = db.collection('staff').doc(reqData.targetEmail);
          const existing = await tx.get(staffRef);
          if (existing.exists) {
            const prev = existing.data();
            const mergedIds = [
              ...new Set([...(Array.isArray(prev.specialtyIds) ? prev.specialtyIds : []), ...reqData.targetSpecialtyIds]),
            ];
            tx.update(staffRef, { specialtyIds: mergedIds, active: true, updatedAt: nowIso });
          } else {
            tx.set(staffRef, {
              email: reqData.targetEmail,
              name: reqData.targetName || reqData.targetEmail,
              role: reqData.targetRole || 'recepcion',
              specialtyIds: reqData.targetSpecialtyIds,
              canApproveClinicChanges: false,
              active: true,
              addedBy: req.user.email,
              createdAt: nowIso,
              updatedAt: nowIso,
            });
          }
        } else if (reqData.type === 'remove_staff') {
          const staffRef = db.collection('staff').doc(reqData.targetEmail);
          const existing = await tx.get(staffRef);
          if (existing.exists) {
            const prev = existing.data();
            const remaining = (Array.isArray(prev.specialtyIds) ? prev.specialtyIds : []).filter(
              (id) => !reqData.targetSpecialtyIds.includes(id)
            );
            if (remaining.length > 0) {
              tx.update(staffRef, { specialtyIds: remaining, updatedAt: nowIso });
            } else {
              tx.delete(staffRef);
            }
          }
        } else if (reqData.type === 'add_doctor' && reqData.specialtyPayload) {
          const p = reqData.specialtyPayload;
          const specRef = db.collection('specialties').doc(p.id);
          const existingSpec = await tx.get(specRef);
          if (existingSpec.exists) {
            const err = new Error('Ya existe una especialidad con ese identificador.');
            err.statusCode = 409;
            throw err;
          }
          const allSnap = await tx.get(db.collection('specialties').limit(40));
          const staffRef = p.doctorEmail ? db.collection('staff').doc(p.doctorEmail) : null;
          const existingStaff = staffRef ? await tx.get(staffRef) : null;

          tx.set(specRef, {
            id: p.id,
            name: p.name,
            doctorName: p.doctorName,
            doctorEmail: p.doctorEmail || '',
            description: p.description || `Consulta de ${p.name}.`,
            durationMinutes: p.durationMinutes || 30,
            startHour: p.startHour ?? 8,
            endHour: p.endHour ?? 17,
            active: true,
            displayOrder: allSnap.size + 1,
          });
          if (staffRef) {
            if (existingStaff?.exists) {
              const prev = existingStaff.data() || {};
              const mergedIds = [
                ...new Set([...(Array.isArray(prev.specialtyIds) ? prev.specialtyIds : []), p.id]),
              ];
              tx.update(staffRef, {
                specialtyIds: mergedIds,
                active: true,
                updatedAt: nowIso,
              });
            } else {
              tx.set(staffRef, {
                email: p.doctorEmail,
                name: p.doctorName,
                role: 'medico',
                specialtyIds: [p.id],
                canApproveClinicChanges: false,
                active: true,
                addedBy: req.user.email,
                createdAt: nowIso,
                updatedAt: nowIso,
              });
            }
          }
        } else if (reqData.type === 'update_specialty' && reqData.specialtyPayload) {
          const p = reqData.specialtyPayload;
          const specRef = db.collection('specialties').doc(p.id);
          const existingSpec = await tx.get(specRef);
          if (!existingSpec.exists) {
            const err = new Error('La especialidad solicitada ya no existe.');
            err.statusCode = 404;
            throw err;
          }
          tx.update(specRef, {
            startHour: p.startHour,
            endHour: p.endHour,
            durationMinutes: p.durationMinutes,
          });
        }
      }

      tx.update(ref, {
        status: newStatus,
        reviewedByEmail: req.user.email,
        reviewedAt: nowIso,
      });

      return {
        id: requestId,
        ...reqData,
        status: newStatus,
        reviewedByEmail: req.user.email,
        reviewedAt: nowIso,
      };
    });

    return res.json({ request: updatedRequest });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Decision on access request error:', err);
    return res.status(500).json({ error: 'No se pudo procesar la decisión.' });
  }
});

// Public clinic contact settings (Admin or Director write)
app.put('/api/admin/settings', requireAuth, requireDirectorOrAdmin, async (req, res) => {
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

app.all('/api/{*splat}', (_req, res) => {
  res.status(404).json({ error: 'Ruta de API no encontrada.' });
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
  console.log(`CitaMed v3 listening on http://localhost:${port}`);
});
