import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  AlertTriangle,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  Settings,
  Shield,
} from 'lucide-react';
import {
  adminBlockSlots,
  adminUnblockSlot,
  adminUpdateAppointment,
  bootstrapSpecialties,
  closeDayForEmergency,
  createAppointment,
  createPublicAppointmentRequest,
  createSpecialty,
  decideAccessRequest,
  fetchCurrentUserProfile,
  fetchSpecialtyContacts,
  listAccessRequests,
  listStaffMembers,
  removeStaffMember,
  rescheduleAppointment,
  saveCalendarEventLink,
  saveStaffMember,
  submitAccessRequest,
  updateClinicSettings,
  updateSpecialty,
} from './api';
import { BookingModal } from './components/BookingModal';
import {
  CalendarConfirmModal,
  type PendingCalendarAction,
} from './components/CalendarConfirmModal';
import { CloseDayModal } from './components/CloseDayModal';
import { DoctorDirectory } from './components/DoctorDirectory';
import { DragDropCalendar } from './components/DragDropCalendar';
import { PendingRequestsInbox } from './components/PendingRequestsInbox';
import { RescheduleModal } from './components/RescheduleModal';

const AdminPanel = lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const ClinicalWorkspace = lazy(() =>
  import('./components/ClinicalWorkspace').then((m) => ({ default: m.ClinicalWorkspace }))
);
const InventoryPanel = lazy(() =>
  import('./components/InventoryPanel').then((m) => ({ default: m.InventoryPanel }))
);
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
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
  buildCalendarEventTitle,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  updateGoogleCalendarEvent,
} from './services/googleCalendar';
import type {
  AccessRequest,
  Appointment,
  AppointmentModality,
  BookingChannel,
  ClinicSettings,
  RecurrenceType,
  SlotAvailability,
  Specialty,
  SpecialtyContact,
  StaffMember,
  UserProfile,
} from './types';
import { addDaysIso, formatLongDate, getTodayIso, getWeekStartIso } from './utils/schedule';
import {
  buildGoogleMapsUrl,
  buildPatientEmailConfirmationUrl,
  buildPatientWhatsAppConfirmationUrl,
} from './utils/whatsapp';

type ViewTab = 'agenda' | 'pacientes' | 'inventario' | 'gestion';

const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  clinicName: 'Consultorio CitaMed',
  clinicPhone: '',
  whatsappPhone: '',
  address: '',
};

function GoogleGIcon() {
  return (
    <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('agenda');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [clinicSettings, setClinicSettings] = useState<ClinicSettings>(DEFAULT_CLINIC_SETTINGS);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [loadingSpecialties, setLoadingSpecialties] = useState(true);
  const [specialtiesError, setSpecialtiesError] = useState<string | null>(null);
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<string>('medicina-general');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso());
  const [calendarMode, setCalendarMode] = useState<'day' | 'week'>('day');

  const [dayAvailability, setDayAvailability] = useState<SlotAvailability[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [dataSyncError, setDataSyncError] = useState<string | null>(null);

  const [calendarAppointments, setCalendarAppointments] = useState<Appointment[]>([]);
  const [pendingAppointments, setPendingAppointments] = useState<Appointment[]>([]);
  const [rescheduleQueue, setRescheduleQueue] = useState<Appointment[]>([]);
  const [adminAppointments, setAdminAppointments] = useState<Appointment[]>([]);
  const [loadingAdminAppts, setLoadingAdminAppts] = useState(false);
  const [adminDateFilter, setAdminDateFilter] = useState('');

  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);
  const [specialtyContacts, setSpecialtyContacts] = useState<Record<string, SpecialtyContact>>({});

  const [bookingSlot, setBookingSlot] = useState<{
    mode: 'public' | 'reception';
    specialty: Specialty;
    date: string;
    time: string;
  } | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [showCloseDayModal, setShowCloseDayModal] = useState(false);
  const [clinicalAppointment, setClinicalAppointment] = useState<Appointment | null>(null);

  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarAuthError, setCalendarAuthError] = useState<string | null>(null);
  const [pendingCalendarAction, setPendingCalendarAction] = useState<PendingCalendarAction | null>(null);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const [calendarModalError, setCalendarModalError] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
    whatsappUrl?: string | null;
    emailUrl?: string | null;
    calendarAppt?: Appointment | null;
  } | null>(null);

  const bootstrapCalledRef = useRef(false);
  const isStaff = Boolean(profile?.isStaff);

  const visibleSpecialties = useMemo(() => {
    if (!profile?.isStaff || profile.isAdmin) return specialties;
    return specialties.filter((s) => profile.specialtyIds.includes(s.id));
  }, [specialties, profile]);

  const roleBadgeLabel = profile?.isAdmin
    ? 'Admin Master'
    : profile?.canApproveClinicChanges
    ? 'Médico Director'
    : profile?.role === 'medico'
    ? 'Médico'
    : profile?.role === 'enfermeria'
    ? 'Enfermería / Asistente'
    : profile?.role === 'recepcion'
    ? 'Secretaria / Recepción'
    : 'Sin acceso interno';

  function showToast(
    type: 'success' | 'error',
    message: string,
    whatsappUrl?: string | null,
    options?: { emailUrl?: string | null; calendarAppt?: Appointment | null }
  ) {
    setToast({
      type,
      message,
      whatsappUrl,
      emailUrl: options?.emailUrl,
      calendarAppt: options?.calendarAppt,
    });
  }

  useEffect(() => {
    if (!toast) return undefined;
    const hasActions = Boolean(toast.whatsappUrl || toast.emailUrl || toast.calendarAppt);
    const timer = window.setTimeout(() => setToast(null), hasActions ? 14000 : 5500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost';
      window.location.replace(url.toString());
    }
    initGoogleAuth();
  }, []);

  // Public clinic contact settings
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'clinicSettings', 'default'),
      (snap) => {
        if (snap.exists()) {
          setClinicSettings({ ...DEFAULT_CLINIC_SETTINGS, ...(snap.data() as ClinicSettings) });
        }
      },
      (err) => console.warn('Clinic settings notice:', err?.message)
    );
    return () => unsub();
  }, []);

  // Auth + RBAC profile resolution
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        clearAccessToken();
        setCalendarConnected(false);
        setProfile(null);
        setCalendarAppointments([]);
        setPendingAppointments([]);
        setRescheduleQueue([]);
        setAdminAppointments([]);
        setStaffMembers([]);
        setAccessRequests([]);
        setSpecialtyContacts({});
        setActiveTab('agenda');
        return;
      }

      void fetchCurrentUserProfile()
        .then((nextProfile) => {
          setProfile(nextProfile);
          if (nextProfile.isStaff && nextProfile.role === 'medico' && nextProfile.specialtyIds.length === 1) {
            setSelectedSpecialtyId(nextProfile.specialtyIds[0]);
            setCalendarMode('week');
          }
          if (!nextProfile.isStaff) {
            showToast(
              'error',
              'Tu cuenta de Google aún no está registrada como médico o secretaria. Si deseas pedir una cita, no necesitas iniciar sesión.'
            );
          }
        })
        .catch(() => {
          setProfile(null);
          showToast('error', 'No se pudo verificar tu perfil de acceso. Intenta recargar la página.');
        });
    });
    return () => unsub();
  }, []);

  // Public doctor/specialty directory
  useEffect(() => {
    setLoadingSpecialties(true);
    setSpecialtiesError(null);
    const q = query(collection(db, 'specialties'), orderBy('displayOrder', 'asc'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: Specialty[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Specialty, 'id'>) }))
          .filter((s) => s.active !== false);

        if (items.length === 0 && !bootstrapCalledRef.current) {
          bootstrapCalledRef.current = true;
          void bootstrapSpecialties().catch(() => {});
        }
        setSpecialties(items);
        setLoadingSpecialties(false);
        setSpecialtiesError(null);
        if (items.length > 0) {
          setSelectedSpecialtyId((prev) => (items.some((s) => s.id === prev) ? prev : items[0].id));
        }
      },
      (err) => {
        setLoadingSpecialties(false);
        setSpecialtiesError('No fue posible conectar con el servidor de agenda. Verifica tu conexión e intenta nuevamente.');
        handleFirestoreError(err, OperationType.LIST, 'specialties');
      }
    );
    return () => unsub();
  }, []);

  // Public non-PII slot availability (day or 6-day week)
  useEffect(() => {
    setLoadingSlots(true);
    const weekStart = getWeekStartIso(selectedDate);
    const weekEnd = addDaysIso(weekStart, 5);
    const q =
      calendarMode === 'week'
        ? query(collection(db, 'slotAvailability'), where('date', '>=', weekStart), where('date', '<=', weekEnd), limit(240))
        : query(collection(db, 'slotAvailability'), where('date', '==', selectedDate), limit(100));

    const unsub = onSnapshot(
      q,
      (snap) => {
        setDayAvailability(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SlotAvailability, 'id'>) })));
        setLoadingSlots(false);
        setDataSyncError(null);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'slotAvailability');
        setDataSyncError('No se pudo actualizar la disponibilidad de horarios. Revisa tu conexión.');
        setLoadingSlots(false);
      }
    );
    return () => unsub();
  }, [selectedDate, calendarMode]);

  // Scoped appointments for Staff/Doctor/Admin calendar (strictly matches firestore.rules)
  useEffect(() => {
    if (!profile?.isStaff || activeTab !== 'agenda') return undefined;
    const weekStart = getWeekStartIso(selectedDate);
    const weekEnd = addDaysIso(weekStart, 5);
    const allowedIds = profile.isAdmin ? [] : profile.specialtyIds.slice(0, 10);
    if (!profile.isAdmin && allowedIds.length === 0) return undefined;

    const q = profile.isAdmin
      ? calendarMode === 'week'
        ? query(collection(db, 'appointments'), where('date', '>=', weekStart), where('date', '<=', weekEnd), limit(180))
        : query(collection(db, 'appointments'), where('date', '==', selectedDate), limit(100))
      : calendarMode === 'week'
      ? query(
          collection(db, 'appointments'),
          where('specialtyId', 'in', allowedIds),
          where('date', '>=', weekStart),
          where('date', '<=', weekEnd),
          limit(180)
        )
      : query(
          collection(db, 'appointments'),
          where('specialtyId', 'in', allowedIds),
          where('date', '==', selectedDate),
          limit(100)
        );

    const unsub: Unsubscribe = onSnapshot(
      q,
      (snap) => {
        setCalendarAppointments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) })));
        setDataSyncError(null);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
        setDataSyncError('No se pudieron cargar las citas del calendario. Revisa tu conexión o permisos.');
      }
    );
    return () => unsub();
  }, [profile, activeTab, selectedDate, calendarMode]);

  // Pending & Reschedule queues (scoped strictly to user's specialtyIds)
  useEffect(() => {
    if (!profile?.isStaff) return undefined;
    const allowedIds = profile.isAdmin ? [] : profile.specialtyIds.slice(0, 10);
    if (!profile.isAdmin && allowedIds.length === 0) return undefined;

    const qPending = profile.isAdmin
      ? query(collection(db, 'appointments'), where('status', '==', 'pendiente'), limit(30))
      : query(collection(db, 'appointments'), where('specialtyId', 'in', allowedIds), where('status', '==', 'pendiente'), limit(30));

    const qResched = profile.isAdmin
      ? query(collection(db, 'appointments'), where('needsReschedule', '==', true), limit(30))
      : query(collection(db, 'appointments'), where('specialtyId', 'in', allowedIds), where('needsReschedule', '==', true), limit(30));

    const unsub1 = onSnapshot(qPending, (snap) => {
      setPendingAppointments(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      );
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'appointments'));

    const unsub2 = onSnapshot(qResched, (snap) => {
      setRescheduleQueue(
        snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
          .filter((a) => a.status !== 'cancelada' && a.status !== 'completada')
          .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      );
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'appointments'));

    return () => {
      unsub1();
      unsub2();
    };
  }, [profile]);

  // Gestão list view appointments
  useEffect(() => {
    if (!profile?.isStaff || activeTab !== 'gestion') return undefined;
    const allowedIds = profile.isAdmin ? [] : profile.specialtyIds.slice(0, 10);
    if (!profile.isAdmin && allowedIds.length === 0) return undefined;

    setLoadingAdminAppts(true);
    const q = profile.isAdmin
      ? adminDateFilter
        ? query(collection(db, 'appointments'), where('date', '==', adminDateFilter), limit(100))
        : query(collection(db, 'appointments'), orderBy('createdAt', 'desc'), limit(60))
      : adminDateFilter
      ? query(collection(db, 'appointments'), where('specialtyId', 'in', allowedIds), where('date', '==', adminDateFilter), limit(100))
      : query(collection(db, 'appointments'), where('specialtyId', 'in', allowedIds), limit(80));

    const unsub = onSnapshot(
      q,
      (snap) => {
        setAdminAppointments(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Appointment, 'id'>) }))
            .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
        );
        setLoadingAdminAppts(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'appointments');
        setDataSyncError('No se pudo sincronizar la lista de citas de gestión. Revisa tu conexión.');
        setLoadingAdminAppts(false);
      }
    );
    return () => unsub();
  }, [profile, activeTab, adminDateFilter]);

  const handleRefreshTeam = useCallback(async () => {
    if (!profile?.isStaff) return;
    try {
      const [staff, requests, contacts] = await Promise.all([
        listStaffMembers(),
        listAccessRequests(),
        fetchSpecialtyContacts(),
      ]);
      setStaffMembers(staff);
      setAccessRequests(requests);
      setSpecialtyContacts(contacts);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo cargar el equipo.');
    }
  }, [profile]);

  useEffect(() => {
    if (profile?.isStaff) {
      void handleRefreshTeam();
    }
  }, [profile, handleRefreshTeam]);

  const slotMap = useMemo(() => {
    const map = new Map<string, SlotAvailability>();
    for (const item of dayAvailability) map.set(item.id, item);
    return map;
  }, [dayAvailability]);

  async function handleSignIn() {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      showToast('error', 'No fue posible iniciar sesión con Google. Verifica que las ventanas emergentes estén permitidas.');
    }
  }

  async function handleSignOut() {
    clearAccessToken();
    setCalendarConnected(false);
    await signOut(auth);
    showToast('success', 'Sesión cerrada.');
  }

  async function handleConnectGoogleCalendar() {
    setCalendarAuthError(null);
    try {
      initGoogleAuth();
      await getAccessToken({ interactive: true, prompt: '' });
      setCalendarConnected(hasValidAccessToken());
      showToast('success', 'Google Calendar conectado.');
    } catch (err) {
      setCalendarConnected(false);
      setCalendarAuthError(err instanceof Error ? err.message : 'No se pudo autorizar Google Calendar.');
    }
  }

  function getAttendeesForAppointment(appt: Appointment): string[] {
    const set = new Set<string>();
    const spec = specialties.find((s) => s.id === appt.specialtyId);
    const doctorEmail = specialtyContacts[appt.specialtyId]?.doctorEmail || spec?.doctorEmail || '';
    if (doctorEmail) set.add(doctorEmail.toLowerCase());
    if (appt.patientEmail) set.add(appt.patientEmail.toLowerCase());
    return [...set];
  }

  function queueCalendarSyncAction(appt: Appointment) {
    const duration = specialties.find((s) => s.id === appt.specialtyId)?.durationMinutes || 30;
    const attendees = getAttendeesForAppointment(appt);
    const isUpdate = Boolean(appt.googleCalendarEventId);
    setCalendarModalError(null);
    setPendingCalendarAction({
      kind: isUpdate ? 'update' : 'create',
      title: buildCalendarEventTitle(appt),
      actionLabel: isUpdate
        ? 'Actualizar horario en Google Calendar y notificar al médico y paciente'
        : appt.patientEmail
        ? 'Crear evento en Google Calendar e invitar al médico y paciente'
        : 'Agendar evento en Google Calendar del consultorio / médico',
      dateTimeSummary: `${formatLongDate(appt.date)} · ${appt.time} (${duration} min)${
        (appt.occurrenceTotal || 1) > 1 ? ` · Serie ${appt.recurrence} (${appt.occurrenceTotal} sesiones)` : ''
      }`,
      attendees: attendees.length > 0 ? attendees : ['Solo tu calendario principal'],
      affectedCount: appt.occurrenceTotal && appt.occurrenceTotal > 1 ? appt.occurrenceTotal : 1,
      onExecute: async () => {
        if (isUpdate && appt.googleCalendarEventId) {
          const updated = await updateGoogleCalendarEvent(
            appt.googleCalendarEventId,
            appt,
            duration,
            attendees,
            clinicSettings.address
          );
          if (updated.hangoutLink && updated.hangoutLink !== appt.meetUrl) {
            await saveCalendarEventLink(appt.id, appt.googleCalendarEventId, Boolean(appt.seriesId), updated.hangoutLink);
          }
          showToast('success', 'Google Calendar actualizado.');
        } else {
          const created = await createGoogleCalendarEvent(appt, duration, attendees, clinicSettings.address);
          await saveCalendarEventLink(appt.id, created.id, Boolean(appt.seriesId), created.hangoutLink);
          showToast(
            'success',
            created.hangoutLink
              ? 'Evento creado en Google Calendar con enlace de Google Meet.'
              : 'Evento creado en Google Calendar.'
          );
        }
        setCalendarConnected(hasValidAccessToken());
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
      title: buildCalendarEventTitle(appt),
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

  async function handleConfirmBooking(payload: {
    patientName: string;
    patientEmail?: string;
    patientPhone: string;
    reason: string;
    adminNotes?: string;
    bookingChannel: BookingChannel;
    modality: AppointmentModality;
    recurrence: RecurrenceType;
    occurrences: number;
    skipConflicts: boolean;
  }): Promise<{ publicRequestId?: string } | void> {
    if (!bookingSlot) return;
    if (bookingSlot.mode === 'public') {
      const res = await createPublicAppointmentRequest({
        specialtyId: bookingSlot.specialty.id,
        date: bookingSlot.date,
        time: bookingSlot.time,
        patientName: payload.patientName,
        patientPhone: payload.patientPhone,
        patientEmail: payload.patientEmail,
        reason: payload.reason,
        modality: payload.modality,
        recurrence: payload.recurrence,
        occurrences: payload.occurrences,
      });
      return { publicRequestId: res.request.id };
    }

    const res = await createAppointment({
      specialtyId: bookingSlot.specialty.id,
      date: bookingSlot.date,
      time: bookingSlot.time,
      ...payload,
    });
    const duration = bookingSlot.specialty.durationMinutes || 30;
    const waUrl = buildPatientWhatsAppConfirmationUrl(res.appointment, clinicSettings, duration);
    const emailUrl = buildPatientEmailConfirmationUrl(res.appointment, clinicSettings, duration);
    setBookingSlot(null);
    showToast(
      'success',
      res.appointments.length > 1
        ? `Serie confirmada: ${res.appointments.length} citas para ${res.appointment.patientName}.`
        : `Cita confirmada para ${res.appointment.patientName} (${res.appointment.date} · ${res.appointment.time}).`,
      waUrl,
      { emailUrl, calendarAppt: res.appointment }
    );
    if (calendarConnected) queueCalendarSyncAction(res.appointment);
  }

  async function handleDropReschedule(
    appt: Appointment,
    target: { date: string; time: string; specialtyId: string }
  ) {
    try {
      const res = await rescheduleAppointment(appt.id, { ...target, scope: 'single' });
      const duration = specialties.find((s) => s.id === res.appointment.specialtyId)?.durationMinutes || 30;
      const waUrl = buildPatientWhatsAppConfirmationUrl(res.appointment, clinicSettings, duration);
      showToast('success', `Cita movida de ${appt.time} → ${res.appointment.time}.`, waUrl);
      if (res.appointment.googleCalendarEventId) {
        if ((res.appointment.occurrenceTotal || 1) > 1) {
          showToast(
            'success',
            `Cita movida de ${appt.time} → ${res.appointment.time}. Como es parte de una serie en Google Calendar, actualiza solo esa fecha manualmente en Calendar para no mover toda la serie.`,
            waUrl
          );
          return;
        }
        queueCalendarSyncAction(res.appointment);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'No se pudo mover la cita.');
    }
  }

  async function handleRescheduleConfirm(payload: {
    date: string;
    time: string;
    specialtyId: string;
    scope: 'single' | 'series';
  }) {
    if (!rescheduleTarget) return;
    const res = await rescheduleAppointment(rescheduleTarget.id, payload);
    const duration = specialties.find((s) => s.id === res.appointment.specialtyId)?.durationMinutes || 30;
    const waUrl = buildPatientWhatsAppConfirmationUrl(res.appointment, clinicSettings, duration);
    setRescheduleTarget(null);
    showToast(
      'success',
      res.appointments.length > 1
        ? `Se reagendaron ${res.appointments.length} citas al horario ${res.appointment.time}.`
        : `Cita reagendada a ${res.appointment.date} · ${res.appointment.time}.`,
      waUrl
    );
    if (res.appointment.googleCalendarEventId) {
      if (payload.scope === 'single' && (res.appointment.occurrenceTotal || 1) > 1) {
        return;
      }
      queueCalendarSyncAction(res.appointment);
    }
  }

  const pendingReqCount = accessRequests.filter((r) => r.status === 'pendiente').length;
  const totalInboxCount = pendingAppointments.length + rescheduleQueue.length;

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <a href="#agenda" className="brand" onClick={(e) => { e.preventDefault(); setActiveTab('agenda'); }}>
            <div className="brand-mark" aria-hidden="true">
              <Activity size={20} />
            </div>
            <div>
              <span className="brand-name">{clinicSettings.clinicName || 'CitaMed'}</span>
              <span className="brand-sub">Consultorio y Agenda Clínica</span>
            </div>
          </a>

          {isStaff && (
            <nav className="nav-tabs" aria-label="Navegación principal">
              <button
                id="nav-agenda"
                type="button"
                className={`nav-tab ${activeTab === 'agenda' ? 'active' : ''}`}
                onClick={() => setActiveTab('agenda')}
              >
                <Calendar size={16} />
                {profile?.role === 'medico' ? 'Mi agenda' : 'Agenda'}
                {totalInboxCount > 0 && (
                  <span className="badge badge-pendiente" style={{ padding: '0.06rem 0.42rem' }}>
                    {totalInboxCount}
                  </span>
                )}
              </button>
              <button
                id="nav-pacientes"
                type="button"
                className={`nav-tab ${activeTab === 'pacientes' ? 'active' : ''}`}
                onClick={() => setActiveTab('pacientes')}
              >
                <ClipboardList size={16} />
                Pacientes
              </button>
              <button
                id="nav-inventario"
                type="button"
                className={`nav-tab ${activeTab === 'inventario' ? 'active' : ''}`}
                onClick={() => setActiveTab('inventario')}
              >
                <Package size={16} />
                Inventario
              </button>
              <button
                id="nav-gestion"
                type="button"
                className={`nav-tab ${activeTab === 'gestion' ? 'active' : ''}`}
                onClick={() => setActiveTab('gestion')}
              >
                <Settings size={16} />
                Gestión
                {pendingReqCount > 0 && (
                  <span className="badge badge-reschedule" style={{ padding: '0.06rem 0.42rem' }}>
                    {pendingReqCount}
                  </span>
                )}
              </button>
            </nav>
          )}

          <div className="auth-controls">
            {!authReady ? null : user ? (
              <>
                <div className="user-chip">
                  {user.photoURL ? (
                    <img src={user.photoURL} alt="" className="user-avatar" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="user-avatar">{(user.displayName || user.email || 'U').charAt(0).toUpperCase()}</div>
                  )}
                  <div className="user-meta">
                    <span className="user-name">{profile?.name || user.displayName || user.email}</span>
                    <span className="user-role">{roleBadgeLabel}</span>
                  </div>
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleSignOut()}>
                  <LogOut size={16} /> Salir
                </button>
              </>
            ) : (
              <button id="header-signin-btn" type="button" className="btn btn-secondary btn-sm" onClick={() => void handleSignIn()}>
                <LogIn size={15} /> Acceso personal
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="container">
        {dataSyncError && (
          <div className="alert alert-error" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={17} />
              <span>{dataSyncError}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDataSyncError(null)}>
              Cerrar
            </button>
          </div>
        )}

        {toast && (
          <div className={`alert ${toast.type === 'success' ? 'alert-success' : 'alert-error'}`} role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              {toast.type === 'error' ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}
              <span>{toast.message}</span>
              {toast.whatsappUrl && (
                <a href={toast.whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-whatsapp btn-sm">
                  <MessageCircle size={14} /> WhatsApp + enlace Calendar
                </a>
              )}
              {toast.emailUrl && (
                <a href={toast.emailUrl} className="btn btn-secondary btn-sm">
                  <Mail size={14} /> Enviar por correo
                </a>
              )}
              {toast.calendarAppt && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const target = toast.calendarAppt!;
                    setToast(null);
                    queueCalendarSyncAction(target);
                  }}
                >
                  <CalendarCheck2 size={14} />
                  {toast.calendarAppt.googleCalendarEventId ? 'Actualizar GCal' : 'Invitar por GCal'}
                </button>
              )}
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setToast(null)}>Cerrar</button>
          </div>
        )}

        {activeTab === 'agenda' && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">
                  {isStaff
                    ? profile?.role === 'medico'
                      ? 'Mi Agenda Médica'
                      : 'Agenda de Recepción'
                    : 'Doctores y Horarios Disponibles'}
                </h1>
                <p className="page-subtitle">
                  {isStaff
                    ? 'Aprobación de solicitudes, agendado rápido por llamada con autocompletado, Drag & Drop y confirmación por WhatsApp o Google Calendar.'
                    : 'Elige un doctor y toca cualquier horario libre para solicitar tu cita en línea (sin cuenta), por WhatsApp o llamada.'}
                </p>
              </div>
              {!isStaff && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {clinicSettings.clinicPhone && (
                    <a href={`tel:${clinicSettings.clinicPhone.replace(/[^\d+]/g, '')}`} className="privacy-note tabular" style={{ textDecoration: 'none', fontWeight: 600 }}>
                      <Phone size={14} color="var(--brand)" /> Llamar: {clinicSettings.clinicPhone}
                    </a>
                  )}
                  {buildGoogleMapsUrl(clinicSettings.address) && (
                    <a
                      href={buildGoogleMapsUrl(clinicSettings.address)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="privacy-note"
                      style={{ textDecoration: 'none', fontWeight: 600 }}
                    >
                      <MapPin size={14} color="var(--brand)" /> Cómo llegar
                    </a>
                  )}
                  <div className="privacy-note">
                    <Shield size={15} color="var(--brand)" /> Privacidad protegida
                  </div>
                </div>
              )}
            </div>

            {!isStaff && (
              <DoctorDirectory
                specialties={specialties}
                selectedSpecialtyId={selectedSpecialtyId}
                onSelectDoctor={(id) => {
                  setSelectedSpecialtyId(id);
                  setCalendarMode('week');
                }}
              />
            )}

            {isStaff && (
              <>
                <PendingRequestsInbox
                  pendingAppointments={pendingAppointments}
                  rescheduleQueue={rescheduleQueue}
                  specialties={specialties}
                  clinicSettings={clinicSettings}
                  onConfirm={async (appt, after) => {
                    const updated = await adminUpdateAppointment(appt.id, { status: 'confirmada' });
                    const duration = specialties.find((s) => s.id === appt.specialtyId)?.durationMinutes || 30;
                    const waUrl = buildPatientWhatsAppConfirmationUrl(updated, clinicSettings, duration);
                    const emailUrl = buildPatientEmailConfirmationUrl(updated, clinicSettings, duration);
                    showToast(
                      'success',
                      `Cita de ${updated.patientName} confirmada.`,
                      after !== 'whatsapp' ? waUrl : null,
                      {
                        emailUrl: after !== 'gcal' ? emailUrl : null,
                        calendarAppt: after !== 'gcal' ? updated : null,
                      }
                    );
                    if (after === 'whatsapp' && waUrl) window.open(waUrl, '_blank', 'noopener,noreferrer');
                    if (after === 'gcal') queueCalendarSyncAction(updated);
                  }}
                  onReschedule={(appt) => setRescheduleTarget(appt)}
                  onReject={async (id) => {
                    await adminUpdateAppointment(id, { status: 'cancelada' });
                    showToast('success', 'Cita cancelada y bloque liberado.');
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
                      Invita automáticamente al médico (y al paciente si dio correo) y sincroniza series recurrentes.
                    </p>
                  </div>
                  <div className="gcal-bar-actions">
                    {calendarConnected ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { revokeAccessToken(); setCalendarConnected(false); }}>
                        Desconectar
                      </button>
                    ) : (
                      <button id="connect-gcal-btn" type="button" className="gsi-material-button" onClick={() => void handleConnectGoogleCalendar()}>
                        <GoogleGIcon /> <span>Conectar Google Calendar</span>
                      </button>
                    )}
                  </div>
                </div>

                {calendarAuthError && (
                  <div className="alert alert-error" role="alert">
                    <div>{calendarAuthError}</div>
                  </div>
                )}
              </>
            )}

            <DragDropCalendar
              isStaff={isStaff}
              clinicSettings={clinicSettings}
              specialties={visibleSpecialties}
              loadingSpecialties={loadingSpecialties}
              specialtiesError={specialtiesError}
              selectedDate={selectedDate}
              onSelectedDateChange={setSelectedDate}
              calendarMode={calendarMode}
              onCalendarModeChange={setCalendarMode}
              selectedSpecialtyId={selectedSpecialtyId}
              onSelectedSpecialtyIdChange={setSelectedSpecialtyId}
              appointments={isStaff ? calendarAppointments : []}
              slotMap={slotMap}
              loadingSlots={loadingSlots}
              calendarConnected={calendarConnected}
              onDropReschedule={handleDropReschedule}
              onQuickBookSlot={(target) =>
                setBookingSlot({
                  mode: isStaff ? 'reception' : 'public',
                  specialty: target.specialty,
                  date: target.date,
                  time: target.time,
                })
              }
              onOpenRescheduleModal={(appt) => setRescheduleTarget(appt)}
              onOpenCloseDay={isStaff ? () => setShowCloseDayModal(true) : undefined}
              onOpenClinicalChart={
                isStaff
                  ? (appt) => {
                      setClinicalAppointment(appt);
                      setActiveTab('pacientes');
                    }
                  : undefined
              }
              onUpdateAppointment={
                isStaff
                  ? async (id, payload) => {
                      const updated = await adminUpdateAppointment(id, payload);
                      const duration = specialties.find((s) => s.id === updated.specialtyId)?.durationMinutes || 30;
                      const waUrl =
                        payload.status === 'confirmada'
                          ? buildPatientWhatsAppConfirmationUrl(updated, clinicSettings, duration)
                          : null;
                      showToast('success', 'Cita actualizada.', waUrl);
                    }
                  : undefined
              }
              onRequestCalendarSync={isStaff ? queueCalendarSyncAction : undefined}
              onRequestCalendarDelete={isStaff ? queueCalendarDeleteAction : undefined}
            />
          </>
        )}

        {activeTab === 'pacientes' && profile?.isStaff && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Fichas Clínicas y Pacientes</h1>
                <p className="page-subtitle">
                  Documentación de ingreso, triaje de enfermería, nota privada exclusiva del médico, recetas imprimibles, exámenes y seguimiento.
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} /> Volver al calendario
              </button>
            </div>
            <Suspense fallback={<div className="skeleton-box" style={{ height: 180 }} />}>
              <ClinicalWorkspace
                profile={profile}
                clinicSettings={clinicSettings}
                visibleSpecialties={visibleSpecialties}
                initialAppointment={clinicalAppointment}
                onClearInitialAppointment={() => setClinicalAppointment(null)}
                onScheduleFollowUp={(spec, suggestedDate) => {
                  setSelectedSpecialtyId(spec.id);
                  setSelectedDate(suggestedDate);
                  setCalendarMode('day');
                  setActiveTab('agenda');
                  showToast('success', `Calendario posicionado en ${suggestedDate} para agendar el control con ${spec.doctorName}.`);
                }}
                onNotify={(type, msg) => showToast(type, msg)}
              />
            </Suspense>
          </>
        )}

        {activeTab === 'inventario' && profile?.isStaff && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Inventario y Kardex</h1>
                <p className="page-subtitle">
                  Control mixto (bodega general del consultorio e inventario privado por especialidad), alertas de stock bajo, vencimientos y Kardex auditable.
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} /> Volver al calendario
              </button>
            </div>
            <Suspense fallback={<div className="skeleton-box" style={{ height: 180 }} />}>
              <InventoryPanel
                profile={profile}
                visibleSpecialties={visibleSpecialties}
                onNotify={(type, msg) => showToast(type, msg)}
              />
            </Suspense>
          </>
        )}

        {activeTab === 'gestion' && profile?.isStaff && (
          <>
            <div className="page-header">
              <div>
                <h1 className="page-title">Gestión y Aprobaciones</h1>
                <p className="page-subtitle">
                  Control de citas, bloqueos de horarios, equipo aislado (secretarias y médicos) y solicitudes críticas con aprobación del médico.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setActiveTab('agenda')}>
                <Calendar size={16} /> Volver al calendario
              </button>
            </div>

            <Suspense fallback={<div className="skeleton-box" style={{ height: 180 }} />}>
              <AdminPanel
                profile={profile}
                clinicSettings={clinicSettings}
                onSaveClinicSettings={async (payload) => {
                  const updated = await updateClinicSettings(payload);
                  setClinicSettings(updated);
                  showToast('success', 'Contacto y WhatsApp actualizados.');
                }}
                specialties={specialties}
                specialtyContacts={specialtyContacts}
                visibleSpecialties={visibleSpecialties}
                appointments={adminAppointments}
                loadingAppointments={loadingAdminAppts}
                adminDateFilter={adminDateFilter}
                onAdminDateFilterChange={setAdminDateFilter}
                selectedDate={selectedDate}
                onSelectedDateChange={setSelectedDate}
                slotMap={slotMap}
                onOpenRescheduleModal={(appt) => setRescheduleTarget(appt)}
                onOpenCloseDay={() => setShowCloseDayModal(true)}
                onUpdateAppointment={async (id, payload) => {
                  const updated = await adminUpdateAppointment(id, payload);
                  const duration = specialties.find((s) => s.id === updated.specialtyId)?.durationMinutes || 30;
                  const waUrl =
                    payload.status === 'confirmada'
                      ? buildPatientWhatsAppConfirmationUrl(updated, clinicSettings, duration)
                      : null;
                  showToast('success', 'Cita actualizada.', waUrl);
                }}
                onBlockSlots={async (payload) => {
                  const res = await adminBlockSlots(payload);
                  showToast('success', `Se bloquearon ${res.blockedCount} bloque(s).`);
                }}
                onUnblockSlot={async (slotId) => {
                  await adminUnblockSlot(slotId);
                  showToast('success', 'Bloque liberado.');
                }}
                onRequestCalendarSync={queueCalendarSyncAction}
                staffMembers={staffMembers}
                accessRequests={accessRequests}
                onRefreshTeam={handleRefreshTeam}
                onSaveStaffDirect={async (payload) => {
                  await saveStaffMember(payload);
                  showToast('success', 'Integrante guardado.');
                  await handleRefreshTeam();
                }}
                onRemoveStaffDirect={async (email, unlinkSpecialtyId) => {
                  const res = await removeStaffMember(email, unlinkSpecialtyId);
                  showToast(
                    'success',
                    res.removedCompletely
                      ? `Se revocó el acceso de ${email}.`
                      : `Se desvinculó a ${email} de esta agenda (conserva acceso a sus otros médicos).`
                  );
                  await handleRefreshTeam();
                }}
                onSubmitAccessRequest={async (payload) => {
                  await submitAccessRequest(payload);
                  showToast('success', 'Solicitud enviada para aprobación del médico.');
                  await handleRefreshTeam();
                }}
                onDecideAccessRequest={async (requestId, decision) => {
                  await decideAccessRequest(requestId, decision);
                  showToast('success', decision === 'approve' ? 'Cambio aprobado y aplicado.' : 'Solicitud rechazada.');
                  await handleRefreshTeam();
                }}
                onCreateSpecialty={async (payload) => {
                  await createSpecialty(payload);
                  showToast('success', 'Nuevo doctor / especialidad agregado.');
                  await handleRefreshTeam();
                }}
                onUpdateSpecialty={async (specialtyId, payload) => {
                  const res = await updateSpecialty(specialtyId, payload);
                  if (res.contact) {
                    setSpecialtyContacts((prev) => ({
                      ...prev,
                      [specialtyId]: res.contact!,
                    }));
                  }
                  showToast(
                    'success',
                    res.warning || 'Horario y contacto privado actualizados.'
                  );
                }}
              />
            </Suspense>
          </>
        )}
      </main>

      {bookingSlot && (
        <BookingModal
          mode={bookingSlot.mode}
          specialty={bookingSlot.specialty}
          date={bookingSlot.date}
          time={bookingSlot.time}
          clinicSettings={clinicSettings}
          onClose={() => setBookingSlot(null)}
          onConfirm={handleConfirmBooking}
        />
      )}

      {rescheduleTarget && (
        <RescheduleModal
          appointment={rescheduleTarget}
          specialties={visibleSpecialties}
          canChangeSpecialty={visibleSpecialties.length > 1}
          onClose={() => setRescheduleTarget(null)}
          onConfirm={handleRescheduleConfirm}
        />
      )}

      {showCloseDayModal && isStaff && (
        <CloseDayModal
          specialties={visibleSpecialties}
          defaultSpecialtyId={selectedSpecialtyId}
          defaultDate={selectedDate}
          clinicSettings={clinicSettings}
          onClose={() => setShowCloseDayModal(false)}
          onExecute={(payload) => closeDayForEmergency(payload)}
          onRequestCalendarDelete={queueCalendarDeleteAction}
        />
      )}

      {pendingCalendarAction && (
        <CalendarConfirmModal
          action={pendingCalendarAction}
          busy={calendarBusy}
          error={calendarModalError}
          onConfirm={async () => {
            setCalendarBusy(true);
            setCalendarModalError(null);
            try {
              await pendingCalendarAction.onExecute();
              setPendingCalendarAction(null);
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Error al sincronizar con Google Calendar.';
              if (msg.includes('401')) setCalendarConnected(false);
              setCalendarModalError(msg);
            } finally {
              setCalendarBusy(false);
            }
          }}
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
