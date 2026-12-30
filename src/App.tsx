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
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  LogIn,
  LogOut,
  Shield,
  ShieldCheck,
  Stethoscope,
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
  buildSlotId,
  formatLongDate,
  generateTimeSlots,
  getTodayIso,
  getUpcomingDates,
  getWeekStartIso,
  isPastDate,
} from './utils/schedule';

type ViewTab = 'agenda' | 'mis-citas' | 'admin';

function getStandaloneUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('agenda');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showOpenInBrowser, setShowOpenInBrowser] = useState(false);

  const [isStaffRole, setIsStaffRole] = useState(false);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [loadingSpecialties, setLoadingSpecialties] = useState(true);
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
  const autoOpenedAdminRef = useRef(false);
  const isAdmin = isAdminEmail(user?.email, user?.emailVerified);
  const canOperateReception = isAdmin || isStaffRole;
  const upcomingDates = useMemo(() => getUpcomingDates(10), []);
  const standaloneUrl = useMemo(() => getStandaloneUrl(), []);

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
        autoOpenedAdminRef.current = false;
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

      if (isAdminEmail(nextUser.email, nextUser.emailVerified) && !autoOpenedAdminRef.current) {
        autoOpenedAdminRef.current = true;
        setActiveTab('admin');
      }

      void fetchCurrentUserProfile()
        .then((profile) => {
          setIsStaffRole(profile.isStaff);
          if ((profile.isAdmin || profile.isStaff) && !autoOpenedAdminRef.current) {
            autoOpenedAdminRef.current = true;
            setActiveTab('admin');
          }
        })
        .catch(() => {
          setIsStaffRole(false);
        });
    });
    return () => unsub();
  }, []);

  // Subscribe to public specialties catalog (bounded limit 20)
  useEffect(() => {
    setLoadingSpecialties(true);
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
        setLoadingSpecialties(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'specialties');
        setLoadingSpecialties(false);
      }
    );
    return () => unsub();
  }, []);

  // Subscribe to public non-PII slot availability (single day on agenda/day view, or 6-day week range in week view)
  useEffect(() => {
    setLoadingSlots(true);
    const inWeekView = activeTab === 'admin' && canOperateReception && calendarMode === 'week';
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
  }, [selectedDate, activeTab, canOperateReception, calendarMode]);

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

  // Subscribe to reception/admin list appointments ONLY when staff/admin is on admin tab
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

  // Subscribe to Drag & Drop Calendar appointments for active day or week range (bounded limit)
  useEffect(() => {
    if (!user || !canOperateReception || activeTab !== 'admin') {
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

  const selectedSpecialty = useMemo(
    () => specialties.find((s) => s.id === selectedSpecialtyId) || specialties[0] || null,
    [specialties, selectedSpecialtyId]
  );

  const slotMap = useMemo(() => {
    const map = new Map<string, SlotAvailability>();
    for (const item of dayAvailability) {
      map.set(item.id, item);
    }
    return map;
  }, [dayAvailability]);

  const timeSlots = useMemo(() => {
    if (!selectedSpecialty) return [];
    return generateTimeSlots(
      selectedSpecialty.startHour,
      selectedSpecialty.endHour,
      selectedSpecialty.durationMinutes
    );
  }, [selectedSpecialty]);

  const slotStats = useMemo(() => {
    if (!selectedSpecialty) return { free: 0, booked: 0, blocked: 0 };
    let free = 0;
    let booked = 0;
    let blocked = 0;
    for (const time of timeSlots) {
      const entry = slotMap.get(buildSlotId(selectedSpecialty.id, selectedDate, time));
      if (!entry) free += 1;
      else if (entry.status === 'booked') booked += 1;
      else blocked += 1;
    }
    return { free, booked, blocked };
  }, [selectedSpecialty, timeSlots, slotMap, selectedDate]);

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

    if (mode === 'patient') {
      setActiveTab('mis-citas');
    } else if (calendarConnected && result.appointment) {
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
      if (updated.googleCalendarEventId) {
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
          : 'Tu cita fue cancelada y el horario quedó libre nuevamente.'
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
              Agenda pública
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
                <ShieldCheck size={16} />
                {isAdmin ? 'Recepción y médico' : 'Panel recepción'}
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
            {canOperateReception && (
              <div className="alert alert-info" style={{ alignItems: 'center' }}>
                <div>
                  Estás conectado como <strong>{isAdmin ? 'Médico Administrador' : 'Recepción'}</strong>. Abre el tablero interactivo con <strong>Drag &amp; Drop</strong>, agenda por teléfono y sincronización con Google Calendar.
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setActiveTab('admin')}>
                  Abrir Calendario Drag &amp; Drop
                </button>
              </div>
            )}

            <div className="page-header">
              <div>
                <h1 className="page-title">Disponibilidad de Citas Médicas</h1>
                <p className="page-subtitle">
                  Selecciona una especialidad y elige un horario libre para agendar tu consulta única o recurrente.
                </p>
              </div>
              <div className="privacy-note">
                <Shield size={15} color="var(--brand)" />
                <span>Agenda pública sin datos personales de pacientes</span>
              </div>
            </div>

            <div className="section-label">
              <Stethoscope size={15} />
              1. Elige la especialidad
            </div>

            {loadingSpecialties ? (
              <div className="specialty-grid">
                <div className="skeleton-box" style={{ height: 92 }} />
                <div className="skeleton-box" style={{ height: 92 }} />
                <div className="skeleton-box" style={{ height: 92 }} />
              </div>
            ) : (
              <div className="specialty-grid">
                {specialties.map((spec) => (
                  <button
                    key={spec.id}
                    id={`specialty-${spec.id}`}
                    type="button"
                    className={`specialty-card ${selectedSpecialty?.id === spec.id ? 'selected' : ''}`}
                    onClick={() => setSelectedSpecialtyId(spec.id)}
                  >
                    <span className="specialty-title">{spec.name}</span>
                    <span className="specialty-doctor">{spec.doctorName}</span>
                    <span className="specialty-hours tabular">
                      {String(spec.startHour).padStart(2, '0')}:00 – {String(spec.endHour).padStart(2, '0')}:00 ·{' '}
                      {spec.durationMinutes} min
                    </span>
                  </button>
                ))}
              </div>
            )}

            <section className="card">
              <div className="section-label">
                <Calendar size={15} />
                2. Selecciona fecha y bloque horario
              </div>

              <div className="date-controls">
                <div className="date-strip" role="tablist" aria-label="Próximos días">
                  {upcomingDates.map((d) => (
                    <button
                      key={d.iso}
                      type="button"
                      role="tab"
                      aria-selected={selectedDate === d.iso}
                      className={`date-pill tabular ${selectedDate === d.iso ? 'active' : ''}`}
                      onClick={() => setSelectedDate(d.iso)}
                    >
                      <span className="date-pill-day">{d.isToday ? 'Hoy' : d.dayName}</span>
                      <span className="date-pill-num">{d.dayNum}</span>
                      <span className="date-pill-month">{d.monthShort}</span>
                    </button>
                  ))}
                </div>

                <div className="date-input-wrap">
                  <label htmlFor="schedule-date-picker" className="field-label" style={{ whiteSpace: 'nowrap' }}>
                    Otra fecha:
                  </label>
                  <input
                    id="schedule-date-picker"
                    type="date"
                    className="input"
                    min={getTodayIso()}
                    value={selectedDate}
                    onChange={(e) => {
                      if (e.target.value) setSelectedDate(e.target.value);
                    }}
                  />
                </div>
              </div>

              {selectedSpecialty && (
                <div className="schedule-meta-bar">
                  <div className="schedule-selected-info">
                    <h2>
                      {selectedSpecialty.name} · {selectedSpecialty.doctorName}
                    </h2>
                    <p>{formatLongDate(selectedDate)}</p>
                  </div>
                  <div className="legend tabular">
                    <span className="legend-item">
                      <span className="legend-dot free" />
                      Disponibles ({slotStats.free})
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot booked" />
                      Ocupados ({slotStats.booked})
                    </span>
                    <span className="legend-item">
                      <span className="legend-dot blocked" />
                      Bloqueados ({slotStats.blocked})
                    </span>
                  </div>
                </div>
              )}

              {loadingSlots || !selectedSpecialty ? (
                <div className="skeleton-grid">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="skeleton-box" />
                  ))}
                </div>
              ) : isPastDate(selectedDate) ? (
                <div className="empty-state">
                  <h3>Fecha pasada</h3>
                  <p>Selecciona el día de hoy o una fecha futura para consultar horarios disponibles.</p>
                </div>
              ) : (
                <div className="slots-grid tabular">
                  {timeSlots.map((time) => {
                    const slotId = buildSlotId(selectedSpecialty.id, selectedDate, time);
                    const entry = slotMap.get(slotId);
                    const status = entry?.status || 'free';
                    return (
                      <button
                        key={slotId}
                        type="button"
                        disabled={status !== 'free'}
                        className={`slot-btn ${status}`}
                        onClick={() => {
                          if (status === 'free') {
                            setBookingSlot({
                              mode: 'patient',
                              specialty: selectedSpecialty,
                              date: selectedDate,
                              time,
                            });
                          }
                        }}
                      >
                        <span className="slot-time">{time}</span>
                        <span className="slot-status-text">
                          {status === 'free' ? (
                            <>
                              <CheckCircle2 size={13} />
                              Disponible
                            </>
                          ) : status === 'booked' ? (
                            <>
                              <Clock size={13} />
                              Ocupado
                            </>
                          ) : (
                            <>
                              <Lock size={13} />
                              {entry?.blockLabel || 'Bloqueado'}
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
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
                Nueva cita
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
                <h1 className="page-title">
                  {isAdmin ? 'Panel Médico y Recepción' : 'Panel de Recepción y Agenda'}
                </h1>
                <p className="page-subtitle">
                  Arrastra y suelta citas para reagendar al instante, registra citas telefónicas únicas o recurrentes y sincroniza con Google Calendar.
                </p>
              </div>
            </div>

            <AdminPanel
              isAdmin={isAdmin}
              specialties={specialties}
              appointments={adminAppointments}
              calendarAppointments={calendarAppointments}
              loadingAppointments={loadingAdminAppts}
              adminDateFilter={adminDateFilter}
              onAdminDateFilterChange={setAdminDateFilter}
              selectedDate={selectedDate}
              onSelectedDateChange={setSelectedDate}
              calendarMode={calendarMode}
              onCalendarModeChange={setCalendarMode}
              calendarSpecialtyId={selectedSpecialtyId}
              onCalendarSpecialtyIdChange={setSelectedSpecialtyId}
              slotMap={slotMap}
              calendarConnected={calendarConnected}
              calendarAuthError={calendarAuthError}
              onConnectGoogleCalendar={handleConnectGoogleCalendar}
              onDisconnectGoogleCalendar={handleDisconnectGoogleCalendar}
              onDropReschedule={handleDropReschedule}
              onQuickBookSlot={(target) =>
                setBookingSlot({
                  mode: 'reception',
                  specialty: target.specialty,
                  date: target.date,
                  time: target.time,
                })
              }
              onOpenRescheduleModal={(appt) => setRescheduleTarget(appt)}
              onUpdateAppointment={handleAdminUpdateAppointment}
              onBlockSlots={handleAdminBlockSlots}
              onUnblockSlot={handleAdminUnblockSlot}
              onRequestCalendarSync={queueCalendarSyncAction}
              onRequestCalendarDelete={queueCalendarDeleteAction}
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
