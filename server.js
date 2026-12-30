import express from 'express';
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
const ALLOWED_STATUSES = new Set(['pendiente', 'confirmada', 'completada', 'cancelada']);
const DATE_RE = /^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/;
const TIME_RE = /^[0-9]{2}:[0-9]{2}$/;
const SLUG_RE = /^[a-z0-9-]{2,50}$/;
const SLOT_ID_RE = /^[a-z0-9-]+_20[0-9]{2}-[0-9]{2}-[0-9]{2}_[0-9]{4}$/;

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

function isAdminUser(decodedToken) {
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
    req.user = {
      uid: decoded.uid,
      email: decoded.email || '',
      email_verified: Boolean(decoded.email_verified),
      name: decoded.name || '',
      isAdmin: isAdminUser(decoded),
    };
    return next();
  } catch (err) {
    console.error('Auth verification failed:', err?.code || err?.message);
    return res.status(401).json({ error: 'Tu sesión expiró o es inválida. Inicia sesión nuevamente.' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ error: 'Acceso restringido al administrador del consultorio.' });
  }
  return next();
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'citamed',
    timestamp: new Date().toISOString(),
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

app.post('/api/appointments', requireAuth, async (req, res) => {
  try {
    const specialtyId = sanitizeText(req.body?.specialtyId, 50);
    const date = sanitizeText(req.body?.date, 10);
    const time = sanitizeText(req.body?.time, 5);
    const patientName = sanitizeText(req.body?.patientName || req.user.name, 100);
    const patientPhone = sanitizeText(req.body?.patientPhone, 30);
    const reason = sanitizeText(req.body?.reason, 300);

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
      return res.status(400).json({ error: 'Ingresa tu nombre completo para la reserva.' });
    }
    if (reason.length < 3) {
      return res.status(400).json({ error: 'Indica brevemente el motivo de la consulta.' });
    }
    if (!req.user.email) {
      return res.status(400).json({ error: 'Tu cuenta de Google debe tener un correo válido.' });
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

    const slotId = buildSlotId(specialtyId, date, time);
    const slotRef = db.collection('slotAvailability').doc(slotId);
    const appointmentRef = db.collection('appointments').doc();
    const nowIso = new Date().toISOString();

    const createdAppointment = await db.runTransaction(async (tx) => {
      const slotSnap = await tx.get(slotRef);
      if (slotSnap.exists) {
        const existingStatus = slotSnap.data()?.status;
        const msg =
          existingStatus === 'blocked'
            ? 'Este horario fue bloqueado por el consultorio.'
            : 'Este horario acaba de ser reservado. Elige otro bloque disponible.';
        const conflictErr = new Error(msg);
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const appointmentDoc = {
        ownerId: req.user.uid,
        patientName,
        patientEmail: req.user.email,
        patientPhone,
        specialtyId: spec.id,
        specialtyName: spec.name,
        doctorName: spec.doctorName,
        date,
        time,
        slotId,
        reason,
        status: 'pendiente',
        adminNotes: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const slotDoc = {
        specialtyId: spec.id,
        date,
        time,
        status: 'booked',
        blockLabel: '',
        updatedAt: nowIso,
      };

      tx.set(slotRef, slotDoc);
      tx.set(appointmentRef, appointmentDoc);

      return { id: appointmentRef.id, ...appointmentDoc };
    });

    return res.status(201).json({ appointment: createdAppointment });
  } catch (err) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ error: err.message });
    }
    console.error('Create appointment error:', err);
    return res.status(500).json({ error: 'Ocurrió un problema al confirmar tu cita. Intenta nuevamente.' });
  }
});

app.patch('/api/appointments/:id/cancel', requireAuth, async (req, res) => {
  try {
    const appointmentId = sanitizeText(req.params.id, 128);
    if (!appointmentId) {
      return res.status(400).json({ error: 'Identificador de cita inválido.' });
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
      if (appt.ownerId !== req.user.uid && !req.user.isAdmin) {
        const err = new Error('No tienes permiso para cancelar esta cita.');
        err.statusCode = 403;
        throw err;
      }
      if (appt.status === 'cancelada') {
        const err = new Error('Esta cita ya se encuentra cancelada.');
        err.statusCode = 400;
        throw err;
      }
      if (appt.status === 'completada') {
        const err = new Error('No es posible cancelar una cita que ya fue completada.');
        err.statusCode = 400;
        throw err;
      }

      const slotRef = db.collection('slotAvailability').doc(appt.slotId);
      const slotSnap = await tx.get(slotRef);
      if (slotSnap.exists && slotSnap.data()?.status === 'booked') {
        tx.delete(slotRef);
      }

      tx.update(appointmentRef, {
        status: 'cancelada',
        updatedAt: nowIso,
      });

      return { id: apptSnap.id, ...appt, status: 'cancelada', updatedAt: nowIso };
    });

    return res.json({ appointment: updated });
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Cancel appointment error:', err);
    return res.status(500).json({ error: 'No se pudo cancelar la cita.' });
  }
});

app.patch('/api/admin/appointments/:id', requireAuth, requireAdmin, async (req, res) => {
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

app.post('/api/admin/blocks', requireAuth, requireAdmin, async (req, res) => {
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
        error: 'El bloque ya tiene una cita reservada. Cancela la cita antes de bloquear ese horario.',
      });
    }

    return res.status(201).json({ ok: true, ...result });
  } catch (err) {
    console.error('Block slots error:', err);
    return res.status(500).json({ error: 'No se pudo bloquear el horario seleccionado.' });
  }
});

app.delete('/api/admin/blocks/:slotId', requireAuth, requireAdmin, async (req, res) => {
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
