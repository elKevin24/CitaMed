import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  Activity,
  Calendar,
  CalendarCheck,
  CalendarCheck2,
  CheckCircle2,
  ExternalLink,
  LogIn,
  LogOut,
  Settings,
  Shield,
} from 'lucide-react';
import {
  addStaffMember,
  adminBlockSlots,
  adminUnblockSlot,
  adminUpdateAppointment,
  bootstrapSpecialties,
  cancelAppointment,
  createAppointment,
  fetchCurrentUserProfile,
  listStaffMembers,
  removeStaffMember,
  rescheduleAppointment,
  saveCalendarEventLink,
} from './api';
import { AdminPanel } from './components/AdminPanel';
import { BookingModal } from './components/BookingModal';
import {
  CalendarConfirmModal,
  type PendingCalendarAction,
} from './components/CalendarConfirmModal';
import { DragDropCalendar, type CalendarUserMode } from './components/DragDropCalendar';
import { PatientAppointments } from './components/PatientAppointments';
import { RescheduleModal } from './components/RescheduleModal';
import {
  ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isAdminEmail,
  OperationType,
} from './firebase';
import {
  clearAccessToken,
  getAccessToken,
  hasValidAccessToken,
  initGoogleAuth,
  isGoogleClientIdConfigured,
  revokeAccessToken,
} from './services/googleAuth';
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from './services/googleCalendar';
import type {
  Appointment,
  AppointmentStatus,
  RecurrenceType,
  SlotAvailability,
  Specialty,
  StaffMember,
} from './types';
import {
  addDaysIso,
  formatLongDate,
  getTodayIso,
  getWeekStartIso,
} from './utils/schedule';

type ViewTab = 'agenda' | 'mis-citas' | 'admin';

const GCP_PROJECT_ID = 'praxis-lane-ktpdm';

function getStandaloneUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

function GoogleGIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width="18"
      height="18"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('agenda');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showOpenInBrowser, setShowOpenInBrowser] = useState(false);

  const [isStaffRole, setIsStaffRole] = useState(false);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<string>('medicina-general');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso());

  const [calendarMode, setCalendarMode] = useState<'day' | 'week'>('day');
  const [dayAvailability, setDayAvailability] = useState<SlotAvailability[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);

  const [patientAppointments, setPatientAppointments] = useState<Appointment[]>([]);
  const [loadingPatientAppts, setLoadingPatientAppts] = useState(false);

  const [adminAppointments, setAdminAppointments] = useState<Appointment[]>([]);
  const [calendarAppointments, setCalendarAppointments] = useState<Appointment[]>([]);
  const [loadingAdminAppts, setLoadingAdminAppts] = useState(false);
  const [adminDateFilter, setAdminDateFilter] = useState<string>('');

  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);

  const [bookingSlot, setBookingSlot] = useState<{
    mode: 'patient' | 'reception';
    specialty: Specialty;
    date: string;
    time: string;
  } | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);

  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarAuthError, setCalendarAuthError] = useState<string | null>(null);
  const [pendingCalendarAction, setPendingCalendarAction] = useState<PendingCalendarAction | null>(null);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarModalError, setCalendarModalError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const bootstrapCalledRef = useRef(false);
  const isAdmin = isAdminEmail(user?.email, user?.emailVerified);
  const canOperateReception = isAdmin || isStaffRole;
  const calendarUserMode: CalendarUserMode = canOperateReception
    ? 'staff'
    : user
    ? 'patient'
    : 'public';
  const standaloneUrl = useMemo(() => getStandaloneUrl(), []);
  const clientIdReady = isGoogleClientIdConfigured();

  function showToast(type: 'success' | 'error', message: string) {
    setToast({ type, message });
  }

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Normalize 127.0.0.1 to localhost for Firebase Auth & GSI compatibility
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
      window.location.replace(url.toString());
    }
    if (window.self !== window.top) {
      setShowOpenInBrowser(true);
    }
    initGoogleAuth();
  }, []);

  // Track Firebase Authentication state & resolve reception/staff role
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError(null);
      if (!nextUser) {
        clearAccessToken();
        setCalendarConnected(false);
        setIsStaffRole(false);
        setPatientAppointments([]);
        setAdminAppointments([]);
        setCalendarAppointments([]);
        setStaffMembers([]);
        setActiveTab((prev) => (prev === 'admin' ? 'agenda' : prev));
        return;
      }

      void fetchCurrentUserProfile()
        .then((profile) => {
          setIsStaffRole(profile.isStaff);
        })
        .catch(() => {
          setIsStaffRole(false);
        });
    });
    return () => unsub();
  }, []);

  // Subscribe to public specialties catalog (bounded limit 20)
  useEffect(() => {
    const q = query(collection(db, 'specialties'), orderBy('displayOrder', 'asc'), limit(20));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: Specialty[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Specialty, 'id'>) }))
          .filter((s) => s.active !== false);

        if (items.length === 0 && !bootstrapCalledRef.current) {
          bootstrapCalledRef.current = true;
          void bootstrapSpecialties().catch((err) => {
            console.error('Bootstrap failed:', err);
          });
        }

        setSpecialties(items);
        if (items.length > 0) {
          setSelectedSpecialtyId((prev) => (items.some((s) => s.id === prev) ? prev : items[0].id));
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'specialties');
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to public non-PII slot availability (single day or 6-day week range for the main calendar)
  useEffect(() => {
    setLoadingSlots(true);
    const inWeekView = activeTab === 'agenda' && calendarMode === 'week';
    const weekStart = getWeekStartIso(selectedDate);
    const weekEnd = addDaysIso(weekStart, 5);

    const q = inWeekView
      ? query(
          collection(db, 'slotAvailability'),
          where('date', '>=', weekStart),
          where('date', '<=', weekEnd),
          limit(240)
        )
      : query(collection(db, 'slotAvailability'), where('date', '==', selectedDate), limit(100));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: SlotAvailability[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SlotAvailability, 'id'>),
        }));
        setDayAvailability(items);
        setLoadingSlots(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'slotAvailability');
        setLoadingSlots(false);
      }
    );
    return () => unsub();
  }, [selectedDate, activeTab, calendarMode]);

  // Subscribe to patient's own appointments ONLY when authenticated
  useEffect(() => {
    if (!user) {
      setPatientAppointments([]);
      setLoadingPatientAppts(false);
      return undefined;
    }

    setLoadingPatientAppts(true);
    const userEmail = user.email?.toLowerCase();
    const q =
      userEmail && user.emailVerified
        ? query(collection(db, 'appointments'), where('patientEmail', '==', userEmail), limit(50))
        : query(collection(db, 'appointments'), where('ownerId', '==', user.uid), limit(50));

    const unsub: Unsubscribe = onSnapshot(
      q,
      (snap) => {
        const items: Appointment[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
        setPatientAppointments(items);
        setLoadingPatientAppts(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
        setLoadingPatientAppts(false);
      }
    );
    return () => unsub();
  }, [user]);

  // Subscribe to full clinic calendar appointments right on the Home tab when Staff/Admin is logged in
  useEffect(() => {
    if (!user || !canOperateReception || activeTab !== 'agenda') {
      return undefined;
    }
    const weekStart = getWeekStartIso(selectedDate);
    const weekEnd = addDaysIso(weekStart, 5);

    const q =
      calendarMode === 'week'
        ? query(
            collection(db, 'appointments'),
            where('date', '>=', weekStart),
            where('date', '<=', weekEnd),
            limit(180)
          )
        : query(collection(db, 'appointments'), where('date', '==', selectedDate), limit(100));

    const unsub: Unsubscribe = onSnapshot(
      q,
      (snap) => {
        const items: Appointment[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Appointment, 'id'>),
        }));
        setCalendarAppointments(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
      }
    );
    return () => unsub();
  }, [user, canOperateReception, activeTab, selectedDate, calendarMode]);

  // Subscribe to admin list view ONLY when Staff/Admin opens the Administración tab
  useEffect(() => {
    if (!user || !canOperateReception || activeTab !== 'admin') {
      return undefined;
    }

    setLoadingAdminAppts(true);
    const q = adminDateFilter
      ? query(collection(db, 'appointments'), where('date', '==', adminDateFilter), limit(100))
      : query(collection(db, 'appointments'), orderBy('createdAt', 'desc'), limit(60));

    const unsub: Unsubscribe = onSnapshot(
      q,
      (snap) => {
        const items: Appointment[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
        setAdminAppointments(items);
        setLoadingAdminAppts(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
        setLoadingAdminAppts(false);
      }
    );
    return () => unsub();
  }, [user, canOperateReception, activeTab, adminDateFilter]);

  const slotMap = useMemo(() => {
    const map = new Map<string, SlotAvailability>();
    for (const item of dayAvailability) {
      map.set(item.id, item);
    }
    return map;
  }, [dayAvailability]);

  // What appointments are rendered as interactive cards on the main Calendar:
  // - Staff/Admin: all clinic appointments in the selected day/week
  // - Patient: only their own appointments (other slots stay private as "Ocupado")
  // - Public visitor: none (zero PII)
  const visibleCalendarAppointments = useMemo(() => {
    if (canOperateReception) return calendarAppointments;
    if (user) return patientAppointments;
    return [];
  }, [canOperateReception, calendarAppointments, user, patientAppointments]);

  async function handleSignIn(): Promise<User | null> {
    setAuthError(null);
    const currentUrl = new URL(window.location.href);
    if (currentUrl.hostname === '127.0.0.1') {
      currentUrl.hostname = 'localhost';
      window.location.replace(currentUrl.toString());
      return null;
    }

    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowOpenInBrowser(true);
        setAuthError(
          code === 'auth/unauthorized-domain'
            ? 'Este dominio aún se está propagando en la autorización de inicio de sesión. Espera unos segundos y recarga.'
            : 'La ventana de Google Sign-In fue bloqueada o cerrada. Intenta de nuevo o abre la aplicación en una pestaña del navegador.'
        );
      } else {
        setAuthError('No fue posible iniciar sesión con Google. Intenta nuevamente.');
      }
      return null;
    }
  }

  async function handleSignOut() {
    clearAccessToken();
    setCalendarConnected(false);
    await signOut(auth);
    showToast('success', 'Sesión cerrada correctamente.');
  }

  async function handleConnectGoogleCalendar() {
    setCalendarAuthError(null);
    try {
      initGoogleAuth();
      await getAccessToken({ interactive: true, prompt: 'consent' });
      setCalendarConnected(hasValidAccessToken());
      showToast('success', 'Google Calendar conectado correctamente.');
    } catch (err) {
      setCalendarConnected(false);
      setCalendarAuthError(
        err instanceof Error ? err.message : 'No fue posible autorizar Google Calendar.'
      );
    }
  }

  function handleDisconnectGoogleCalendar() {
    revokeAccessToken();
    setCalendarConnected(false);
    showToast('success', 'Google Calendar desconectado de esta sesión.');
  }

  function getDurationForAppointment(appt: Appointment): number {
    const spec = specialties.find((s) => s.id === appt.specialtyId);
    return spec?.durationMinutes || 30;
  }

  function getAttendeesForAppointment(appt: Appointment): string[] {
    const set = new Set<string>();
    if (appt.patientEmail) set.add(appt.patientEmail.toLowerCase());
    if (user?.email) set.add(user.email.toLowerCase());
    set.add(ADMIN_EMAIL);
    return [...set];
  }

  function queueCalendarSyncAction(appt: Appointment) {
    const duration = getDurationForAppointment(appt);
    const attendees = getAttendeesForAppointment(appt);
    const isUpdate = Boolean(appt.googleCalendarEventId);

    setCalendarModalError(null);
    setPendingCalendarAction({
      kind: isUpdate ? 'update' : 'create',
      title: `CitaMed · ${appt.specialtyName} — ${appt.patientName}`,
      actionLabel: isUpdate
        ? 'Actualizar horario del evento en Google Calendar y notificar a los involucrados'
        : 'Crear evento en Google Calendar y enviar invitación a los involucrados',
      dateTimeSummary: `${formatLongDate(appt.date)} · ${appt.time} (${duration} min)`,
      attendees,
      affectedCount: 1,
      onExecute: async () => {
        if (isUpdate && appt.googleCalendarEventId) {
          await updateGoogleCalendarEvent(appt.googleCalendarEventId, appt, duration, attendees);
          setCalendarConnected(hasValidAccessToken());
          showToast('success', 'Google Calendar actualizado y asistentes notificados.');
        } else {
          const created = await createGoogleCalendarEvent(appt, duration, attendees);
          await saveCalendarEventLink(appt.id, created.id, false);
          setCalendarConnected(hasValidAccessToken());
          showToast('success', 'Evento creado en Google Calendar e invitación enviada al paciente.');
        }
      },
    });
  }

  function queueCalendarDeleteAction(appt: Appointment) {
    if (!appt.googleCalendarEventId) return;
    const attendees = getAttendeesForAppointment(appt);
    const eventId = appt.googleCalendarEventId;

    setCalendarModalError(null);
    setPendingCalendarAction({
      kind: 'delete',
      title: `CitaMed · ${appt.specialtyName} — ${appt.patientName}`,
      actionLabel: 'Eliminar evento de Google Calendar y notificar cancelación',
      dateTimeSummary: `${formatLongDate(appt.date)} · ${appt.time}`,
      attendees,
      affectedCount: 1,
      onExecute: async () => {
        await deleteGoogleCalendarEvent(eventId);
        await saveCalendarEventLink(appt.id, '', false);
        setCalendarConnected(hasValidAccessToken());
        showToast('success', 'Evento eliminado de Google Calendar.');
      },
    });
  }

  async function handleConfirmPendingCalendarAction() {
    if (!pendingCalendarAction) return;
    setCalendarBusy(true);
    setCalendarModalError(null);
    try {
      await pendingCalendarAction.onExecute();
      setPendingCalendarAction(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al sincronizar con Google Calendar.';
      if (msg.includes('401')) {
        setCalendarConnected(false);
      }
      setCalendarModalError(msg);
    } finally {
      setCalendarBusy(false);
    }
  }

  async function handleConfirmBooking(payload: {
    patientName: string;
    patientEmail?: string;
    patientPhone: string;
    reason: string;
    adminNotes?: string;
    onBehalfOf: boolean;
    recurrence: RecurrenceType;
    occurrences: number;
    skipConflicts: boolean;
  }) {
    if (!bookingSlot) return;
    const result = await createAppointment({
      specialtyId: bookingSlot.specialty.id,
      date: bookingSlot.date,
      time: bookingSlot.time,
      patientName: payload.patientName,
      patientEmail: payload.patientEmail,
      patientPhone: payload.patientPhone,
      reason: payload.reason,
      adminNotes: payload.adminNotes,
      onBehalfOf: payload.onBehalfOf,
      recurrence: payload.recurrence,
      occurrences: payload.occurrences,
      skipConflicts: payload.skipConflicts,
    });
    const count = result.appointments.length;
    const mode = bookingSlot.mode;
    setBookingSlot(null);

    showToast(
      'success',
      count === 1
        ? `Cita reservada: ${result.appointment.specialtyName} el ${result.appointment.date} a las ${result.appointment.time}.`
        : `Serie creada: ${count} citas agendadas (${result.appointment.specialtyName} a las ${result.appointment.time}).`
    );

    if (mode === 'reception' && calendarConnected && result.appointment) {
      queueCalendarSyncAction(result.appointment);
    }
  }

  async function handleRescheduleConfirm(payload: {
    date: string;
    time: string;
    specialtyId: string;
    scope: 'single' | 'series';
  }) {
    if (!rescheduleTarget) return;
    const result = await rescheduleAppointment(rescheduleTarget.id, payload);
    const updated = result.appointment;
    setRescheduleTarget(null);
    showToast(
      'success',
      result.appointments.length > 1
        ? `Se reagendaron ${result.appointments.length} citas de la serie al horario ${updated.time}.`
        : `Cita reagendada a ${updated.date} · ${updated.time}.`
    );
    if (canOperateReception && updated.googleCalendarEventId) {
      queueCalendarSyncAction(updated);
    }
  }

  async function handleDropReschedule(
    appt: Appointment,
    target: { date: string; time: string; specialtyId: string }
  ) {
    try {
      const result = await rescheduleAppointment(appt.id, {
        date: target.date,
        time: target.time,
        specialtyId: target.specialtyId,
        scope: 'single',
      });
      const updated = result.appointment;
      showToast(
        'success',
        `Cita de ${updated.patientName} movida de ${appt.time} → ${updated.time} (${updated.date}).`
      );
      if (canOperateReception && updated.googleCalendarEventId) {
        queueCalendarSyncAction(updated);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo mover la cita.');
    }
  }

  async function handleCancelAppointment(appointmentId: string, scope: 'single' | 'series') {
    try {
      const res = await cancelAppointment(appointmentId, scope);
      showToast(
        'success',
        res.cancelledCount > 1
          ? `Se cancelaron ${res.cancelledCount} citas de la serie y se liberaron los horarios.`
          : 'La cita fue cancelada y el horario quedó libre nuevamente.'
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo cancelar la cita.');
    }
  }

  async function handleAdminUpdateAppointment(
    appointmentId: string,
    payload: { status?: AppointmentStatus; adminNotes?: string }
  ) {
    try {
      const updated = await adminUpdateAppointment(appointmentId, payload);
      showToast('success', 'Cita actualizada correctamente.');
      if (payload.status === 'cancelada' && updated.googleCalendarEventId) {
        queueCalendarDeleteAction(updated);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo actualizar la cita.');
    }
  }

  async function handleAdminBlockSlots(payload: {
    specialtyId: string;
    date: string;
    times: string[];
    blockLabel?: string;
  }) {
    try {
      const res = await adminBlockSlots(payload);
      showToast(
        'success',
        res.blockedCount === 1
          ? 'Horario bloqueado en la agenda.'
          : `Se bloquearon ${res.blockedCount} bloques horarios.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo bloquear el horario.');
    }
  }

  async function handleAdminUnblockSlot(slotId: string) {
    try {
      await adminUnblockSlot(slotId);
      showToast('success', 'Bloque liberado y disponible para reservas.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo liberar el horario.');
    }
  }

  const handleLoadStaff = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingStaff(true);
    try {
      const list = await listStaffMembers();
      setStaffMembers(list);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo cargar el equipo.');
    } finally {
      setLoadingStaff(false);
    }
  }, [isAdmin]);

  async function handleAddStaff(payload: { email: string; name: string }) {
    try {
      const member = await addStaffMember(payload);
      setStaffMembers((prev) => [...prev.filter((m) => m.email !== member.email), member]);
      showToast('success', `${member.name} (${member.email}) fue autorizada en Recepción.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo agregar al equipo.');
    }
  }

  async function handleRemoveStaff(email: string) {
    try {
      await removeStaffMember(email);
      setStaffMembers((prev) => prev.filter((m) => m.email !== email));
      showToast('success', `Se revocó el acceso de ${email}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo revocar el acceso.');
    }
  }

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <a
            href="#agenda"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('agenda');
            }}
          >
            <div className="brand-mark" aria-hidden="true">
              <Activity size={20} />
            </div>
            <div>
              <span className="brand-name">CitaMed</span>
              <span className="brand-sub">Consultorio y Agenda Clínica</span>
            </div>
          </a>

          <nav className="nav-tabs" aria-label="Navegación principal">
            <button
              id="nav-agenda"
              type="button"
              className={`nav-tab ${activeTab === 'agenda' ? 'active' : ''}`}
              onClick={() => setActiveTab('agenda')}
            >
              <Calendar size={16} />
              Agenda
            </button>
            <button
              id="nav-mis-citas"
              type="button"
              className={`nav-tab ${activeTab === 'mis-citas' ? 'active' : ''}`}
              onClick={() => setActiveTab('mis-citas')}
            >
              <CalendarCheck size={16} />
              Mis citas
              {user &&
                patientAppointments.filter(
                  (a) => a.status === 'pendiente' || a.status === 'confirmada' || a.status === 'en_consulta'
                ).length > 0 && (
                  <span className="badge badge-confirmada" style={{ padding: '0.08rem 0.45rem' }}>
                    {
                      patientAppointments.filter(
                        (a) => a.status === 'pendiente' || a.status === 'confirmada' || a.status === 'en_consulta'
                      ).length
                    }
                  </span>
                )}
            </button>
            {canOperateReception && (
              <button
                id="nav-admin"
                type="button"
                className={`nav-tab ${activeTab === 'admin' ? 'active' : ''}`}
                onClick={() => setActiveTab('admin')}
              >
                <Settings size={16} />
                Gestión
              </button>
            )}
          </nav>

          <div className="auth-controls">
            {!authReady ? null : user ? (
              <>
                <div className="user-chip">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="user-avatar" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="user-avatar" aria-hidden="true">
                      {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="user-meta">
                    <span className="user-name">{user.displayName || user.email}</span>
                    <span className="user-role">
                      {isAdmin ? 'Médico · Admin' : isStaffRole ? 'Recepción' : 'Paciente'}
                    </span>
                  </div>
                </div>
                <button
                  id="signout-btn"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleSignOut()}
                  aria-label="Cerrar sesión"
                >
                  <LogOut size={16} />
                  Salir
                </button>
              </>
            ) : (
              <button id="header-signin-btn" type="button" className="btn btn-primary" onClick={() => void handleSignIn()}>
                <LogIn size={16} />
                Iniciar sesión con Google
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="container">
        {toast && (
          <div className={`alert ${toast.type === 'success' ? 'alert-success' : 'alert-error'}`} role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckCircle2 size={17} />
              <span>{toast.message}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setToast(null)}>
              Cerrar
            </button>
          </div>
        )}

        {authError && !bookingSlot && activeTab === 'agenda' && (
          <div className="alert alert-error" role="alert">
            <div>
              <div>{authError}</div>
              {showOpenInBrowser && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: '0.5rem' }}
                >
                  <ExternalLink size={14} />
                  Abrir en navegador para iniciar sesión
                </a>
              )}
            </div>
          </div>
        )}

        {activeTab === 'agenda' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">
                  {canOperateReception ? 'Agenda del Consultorio' : 'Agenda de Citas Médicas'}
                </h1>
                <p className="page-subtitle">
                  {canOperateReception
                    ? 'Calendario en vivo por día o semana: agenda por teléfono, arrastra citas con Drag & Drop y sincroniza con Google Calendar.'
                    : 'Consulta disponibilidad por especialidad y día, reserva citas únicas o recurrentes y arrastra tus citas para reagendar.'}
                </p>
              </div>
              {!canOperateReception && (
                <div className="privacy-note">
                  <Shield size={15} color="var(--brand)" />
                  <span>Los datos de otros pacientes nunca son visibles</span>
                </div>
              )}
            </div>

            {canOperateReception && (
              <>
                <div className="gcal-bar">
                  <div className="gcal-bar-info">
                    <div className="gcal-bar-title">
                      <CalendarCheck2 size={18} color="var(--brand)" />
                      <strong>Google Calendar</strong>
                      {calendarConnected && <span className="badge badge-confirmada">Conectado</span>}
                    </div>
                    <p className="gcal-bar-desc">
                      {calendarConnected
                        ? 'Al crear o mover una cita con Drag & Drop podrás actualizar el evento en Google Calendar y notificar al paciente.'
                        : 'Conecta Google Calendar para enviar invitaciones automáticas a pacientes y sincronizar cambios de hora.'}
                    </p>
                  </div>
                  <div className="gcal-bar-actions">
                    {calendarConnected ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleDisconnectGoogleCalendar}>
                        Desconectar
                      </button>
                    ) : (
                      <button
                        id="connect-gcal-btn"
                        type="button"
                        className="gsi-material-button"
                        onClick={() => void handleConnectGoogleCalendar()}
                      >
                        <GoogleGIcon />
                        <span>Conectar Google Calendar</span>
                      </button>
                    )}
                  </div>
                </div>

                {!clientIdReady && (
                  <div className="alert alert-info" style={{ fontSize: '0.84rem' }}>
                    <div>
                      <strong>Configura Google Calendar OAuth:</strong> copia tu Web Client ID en{' '}
                      <a
                        href={`https://console.cloud.google.com/auth/clients?project=${GCP_PROJECT_ID}&utm_source=antigravity`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'var(--brand)', fontWeight: 700 }}
                      >
                        Clients <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />
                      </a>
                      .
                    </div>
                  </div>
                )}

                {calendarAuthError && (
                  <div className="alert alert-error" role="alert">
                    <div>{calendarAuthError}</div>
                  </div>
                )}
              </>
            )}

            <DragDropCalendar
              userMode={calendarUserMode}
              specialties={specialties}
              selectedDate={selectedDate}
              onSelectedDateChange={setSelectedDate}
              calendarMode={calendarMode}
              onCalendarModeChange={setCalendarMode}
              selectedSpecialtyId={selectedSpecialtyId}
              onSelectedSpecialtyIdChange={setSelectedSpecialtyId}
              appointments={visibleCalendarAppointments}
              slotMap={slotMap}
              loadingSlots={loadingSlots}
              calendarConnected={calendarConnected}
              onDropReschedule={handleDropReschedule}
              onQuickBookSlot={(target) =>
                setBookingSlot({
                  mode: canOperateReception ? 'reception' : 'patient',
                  specialty: target.specialty,
                  date: target.date,
                  time: target.time,
                })
              }
              onOpenRescheduleModal={(appt) => setRescheduleTarget(appt)}
              onCancelAppointment={handleCancelAppointment}
              onUpdateAppointment={canOperateReception ? handleAdminUpdateAppointment : undefined}
              onRequestCalendarSync={canOperateReception ? queueCalendarSyncAction : undefined}
              onRequestCalendarDelete={canOperateReception ? queueCalendarDeleteAction : undefined}
            />
          </>
        )}

        {activeTab === 'mis-citas' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Mis Citas Médicas</h1>
                <p className="page-subtitle">
                  Revisa tus reservas activas, reagenda a otro horario disponible, agrégalas a tu Google Calendar o cancela cuando lo necesites.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} />
                Ir al calendario
              </button>
            </div>

            <PatientAppointments
              user={user}
              appointments={patientAppointments}
              loading={loadingPatientAppts}
              authError={authError}
              showOpenInBrowser={showOpenInBrowser}
              standaloneUrl={standaloneUrl}
              onSignIn={handleSignIn}
              onCancelAppointment={handleCancelAppointment}
              onOpenReschedule={(appt) => setRescheduleTarget(appt)}
              onGoToSchedule={() => setActiveTab('agenda')}
            />
          </>
        )}

        {activeTab === 'admin' && canOperateReception && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Gestión del Consultorio</h1>
                <p className="page-subtitle">
                  Filtra el listado histórico de citas, bloquea horarios de atención y administra los correos autorizados de recepción.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} />
                Volver al calendario
              </button>
            </div>

            <AdminPanel
              isAdmin={isAdmin}
              specialties={specialties}
              appointments={adminAppointments}
              loadingAppointments={loadingAdminAppts}
              adminDateFilter={adminDateFilter}
              onAdminDateFilterChange={setAdminDateFilter}
              selectedDate={selectedDate}
              onSelectedDateChange={setSelectedDate}
              slotMap={slotMap}
              onOpenRescheduleModal={(appt) => setRescheduleTarget(appt)}
              onUpdateAppointment={handleAdminUpdateAppointment}
              onBlockSlots={handleAdminBlockSlots}
              onUnblockSlot={handleAdminUnblockSlot}
              onRequestCalendarSync={queueCalendarSyncAction}
              staffMembers={staffMembers}
              loadingStaff={loadingStaff}
              onLoadStaff={handleLoadStaff}
              onAddStaff={handleAddStaff}
              onRemoveStaff={handleRemoveStaff}
            />
          </>
        )}
      </main>

      {bookingSlot && (
        <BookingModal
          mode={bookingSlot.mode}
          specialty={bookingSlot.specialty}
          date={bookingSlot.date}
          time={bookingSlot.time}
          user={user}
          authError={authError}
          showOpenInBrowser={showOpenInBrowser}
          standaloneUrl={standaloneUrl}
          onSignIn={handleSignIn}
          onClose={() => setBookingSlot(null)}
          onConfirm={handleConfirmBooking}
        />
      )}

      {rescheduleTarget && (
        <RescheduleModal
          appointment={rescheduleTarget}
          specialties={specialties}
          canChangeSpecialty={canOperateReception}
          onClose={() => setRescheduleTarget(null)}
          onConfirm={handleRescheduleConfirm}
        />
      )}

      {pendingCalendarAction && (
        <CalendarConfirmModal
          action={pendingCalendarAction}
          busy={calendarBusy}
          error={calendarModalError}
          onConfirm={handleConfirmPendingCalendarAction}
          onCancel={() => {
            if (!calendarBusy) {
              setPendingCalendarAction(null);
              setCalendarModalError(null);
            }
          }}
        />
      )}
    </div>
  );
}

export default App;
