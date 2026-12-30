import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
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
  MessageCircle,
  Phone,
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
  updateClinicSettings,
} from './api';
import { AdminPanel } from './components/AdminPanel';
import { BookingModal } from './components/BookingModal';
import {
  CalendarConfirmModal,
  type PendingCalendarAction,
} from './components/CalendarConfirmModal';
import { DragDropCalendar, type CalendarUserMode } from './components/DragDropCalendar';
import { PatientAppointments } from './components/PatientAppointments';
import { PendingRequestsInbox } from './components/PendingRequestsInbox';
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
  BookingChannel,
  ClinicSettings,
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
import { buildPatientWhatsAppConfirmationUrl } from './utils/whatsapp';

type ViewTab = 'agenda' | 'mis-citas' | 'admin';

const GCP_PROJECT_ID = 'praxis-lane-ktpdm';
const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  clinicName: 'Consultorio CitaMed',
  clinicPhone: '',
  whatsappPhone: '',
  address: '',
};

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
  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(DEFAULT_CLINIC_SETTINGS);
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
  const [pendingAppointments, setPendingAppointments] = useState<Appointment[]>([]);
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

  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
    whatsappUrl?: string | null;
  } | null>(null);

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

  function showToast(
    type: 'success' | 'error',
    message: string,
    whatsappUrl?: string | null
  ) {
    setToast({ type, message, whatsappUrl });
  }

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), toast.whatsappUrl ? 10000 : 5500);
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

  // Subscribe to public clinic contact settings (single doc: clinicSettings/default)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'clinicSettings', 'default'),
      (snap) => {
        if (snap.exists()) {
          setClinicSettings({
            ...DEFAULT_CLINIC_SETTINGS,
            ...(snap.data() as ClinicSettings),
          });
        }
      },
      (err) => {
        // Non-blocking: fall back to defaults if doc doesn't exist yet
        console.warn('Clinic settings read notice:', err?.message);
      }
    );
    return () => unsub();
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
        setPendingAppointments([]);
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

  // Subscribe to pending web requests inbox ONLY when Staff/Admin is on the Home calendar
  useEffect(() => {
    if (!user || !canOperateReception || activeTab !== 'agenda') {
      return undefined;
    }

    const q = query(
      collection(db, 'appointments'),
      where('status', '==', 'pendiente'),
      limit(30)
    );
    const unsub: Unsubscribe = onSnapshot(
      q,
      (snap) => {
        const items: Appointment[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
        setPendingAppointments(items);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
      }
    );
    return () => unsub();
  }, [user, canOperateReception, activeTab]);

  // Subscribe to admin list view ONLY when Staff/Admin opens the Gestión tab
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
          showToast('success', 'Evento creado en Google Calendar e invitación enviada.');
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
    bookingChannel: BookingChannel;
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
      bookingChannel: payload.bookingChannel,
      recurrence: payload.recurrence,
      occurrences: payload.occurrences,
      skipConflicts: payload.skipConflicts,
    });
    const count = result.appointments.length;
    const mode = bookingSlot.mode;
    setBookingSlot(null);

    const waUrl =
      mode === 'reception'
        ? buildPatientWhatsAppConfirmationUrl(result.appointment, clinicSettings)
        : null;

    showToast(
      'success',
      mode === 'reception'
        ? count === 1
          ? `Cita confirmada para ${result.appointment.patientName} (${result.appointment.date} · ${result.appointment.time}).`
          : `Serie confirmada: ${count} citas agendadas para ${result.appointment.patientName}.`
        : count === 1
        ? `Solicitud enviada (${result.appointment.specialtyName} · ${result.appointment.date} ${result.appointment.time}). Recepción te enviará la confirmación.`
        : `Solicitud de serie enviada (${count} sesiones). Recepción te enviará la confirmación.`,
      waUrl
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
    const waUrl = canOperateReception
      ? buildPatientWhatsAppConfirmationUrl(updated, clinicSettings)
      : null;

    showToast(
      'success',
      canOperateReception
        ? result.appointments.length > 1
          ? `Se reagendaron ${result.appointments.length} citas de la serie al horario ${updated.time}.`
          : `Cita reagendada a ${updated.date} · ${updated.time}.`
        : `Solicitud de cambio enviada (${updated.date} · ${updated.time}). Recepción confirmará el nuevo horario.`,
      waUrl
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
      const waUrl = canOperateReception
        ? buildPatientWhatsAppConfirmationUrl(updated, clinicSettings)
        : null;
      showToast(
        'success',
        canOperateReception
          ? `Cita de ${updated.patientName} movida de ${appt.time} → ${updated.time} (${updated.date}).`
          : `Tu cita se movió de ${appt.time} → ${updated.time} (quedó pendiente de confirmación por recepción).`,
        waUrl
      );
      if (canOperateReception && updated.googleCalendarEventId) {
        queueCalendarSyncAction(updated);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo mover la cita.');
    }
  }

  async function handleConfirmPendingRequest(
    appt: Appointment,
    afterAction?: 'whatsapp' | 'gcal'
  ) {
    try {
      const updated = await adminUpdateAppointment(appt.id, { status: 'confirmada' });
      const waUrl = buildPatientWhatsAppConfirmationUrl(updated, clinicSettings);
      showToast(
        'success',
        `Cita de ${updated.patientName} (${updated.date} · ${updated.time}) confirmada.`,
        afterAction !== 'whatsapp' ? waUrl : null
      );
      if (afterAction === 'whatsapp' && waUrl) {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } else if (afterAction === 'gcal') {
        queueCalendarSyncAction(updated);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo confirmar la solicitud.');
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
      const waUrl =
        payload.status === 'confirmada'
          ? buildPatientWhatsAppConfirmationUrl(updated, clinicSettings)
          : null;
      showToast('success', 'Cita actualizada correctamente.', waUrl);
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

  async function handleSaveClinicSettings(payload: {
    clinicName: string;
    clinicPhone: string;
    whatsappPhone: string;
    address: string;
  }) {
    try {
      const updated = await updateClinicSettings(payload);
      setClinicSettings(updated);
      showToast('success', 'Datos de contacto y WhatsApp del consultorio guardados.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo guardar la configuración.');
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
              <span className="brand-name">{clinicSettings.clinicName || 'CitaMed'}</span>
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
              {canOperateReception && pendingAppointments.length > 0 && (
                <span className="badge badge-pendiente" style={{ padding: '0.08rem 0.45rem' }}>
                  {pendingAppointments.length}
                </span>
              )}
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <CheckCircle2 size={17} />
              <span>{toast.message}</span>
              {toast.whatsappUrl && (
                <a
                  href={toast.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-whatsapp btn-sm"
                >
                  <MessageCircle size={14} />
                  Enviar confirmación por WhatsApp
                </a>
              )}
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
                  {canOperateReception ? 'Agenda del Consultorio' : 'Horarios Disponibles'}
                </h1>
                <p className="page-subtitle">
                  {canOperateReception
                    ? 'Registra citas por llamada o presenciales (sin requerir correo), aprueba solicitudes en línea, arrastra citas con Drag & Drop y envía confirmaciones por WhatsApp o Google Calendar.'
                    : 'Consulta los horarios libres en tiempo real y envía tu solicitud de cita para que recepción te la confirme.'}
                </p>
              </div>
              {!canOperateReception && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {clinicSettings.clinicPhone && (
                    <a
                      href={`tel:${clinicSettings.clinicPhone.replace(/[^\d+]/g, '')}`}
                      className="privacy-note tabular"
                      style={{ textDecoration: 'none', fontWeight: 600 }}
                    >
                      <Phone size={14} color="var(--brand)" />
                      <span>Citas por llamada: {clinicSettings.clinicPhone}</span>
                    </a>
                  )}
                  <div className="privacy-note">
                    <Shield size={15} color="var(--brand)" />
                    <span>Privacidad protegida</span>
                  </div>
                </div>
              )}
            </div>

            {canOperateReception && (
              <>
                <PendingRequestsInbox
                  pendingAppointments={pendingAppointments}
                  clinicSettings={clinicSettings}
                  onConfirm={handleConfirmPendingRequest}
                  onReschedule={(appt) => setRescheduleTarget(appt)}
                  onReject={async (id) => {
                    await handleAdminUpdateAppointment(id, { status: 'cancelada' });
                  }}
                />

                <div className="gcal-bar">
                  <div className="gcal-bar-info">
                    <div className="gcal-bar-title">
                      <CalendarCheck2 size={18} color="var(--brand)" />
                      <strong>Google Calendar</strong>
                      {calendarConnected && <span className="badge badge-confirmada">Conectado</span>}
                    </div>
                    <p className="gcal-bar-desc">
                      {calendarConnected
                        ? 'Al confirmar o mover una cita con Drag & Drop podrás actualizar el evento en Google Calendar y notificar a los involucrados.'
                        : 'Conecta Google Calendar para enviar invitaciones automáticas a pacientes con correo y mantener sincronizada la agenda del médico.'}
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
              clinicSettings={clinicSettings}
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
                  Revisa el estado de tus solicitudes y citas confirmadas, solicita cambio de horario o cancela cuando lo necesites.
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
                  Filtra el listado histórico de citas, bloquea horarios, administra el equipo de recepción y configura el teléfono y WhatsApp del consultorio.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} />
                Volver al calendario
              </button>
            </div>

            <AdminPanel
              isAdmin={isAdmin}
              clinicSettings={clinicSettings}
              onSaveClinicSettings={handleSaveClinicSettings}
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
          clinicSettings={clinicSettings}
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
