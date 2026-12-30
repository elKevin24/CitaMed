import { useState } from 'react';
import {
  Ban,
  BellRing,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
} from 'lucide-react';
import type { Appointment, ClinicSettings } from '../types';
import { formatShortDate } from '../utils/schedule';
import { buildPatientWhatsAppConfirmationUrl } from '../utils/whatsapp';

interface PendingRequestsInboxProps {
  pendingAppointments: Appointment[];
  clinicSettings: ClinicSettings;
  onConfirm: (appointment: Appointment, afterAction?: 'whatsapp' | 'gcal') => Promise<void>;
  onReschedule: (appointment: Appointment) => void;
  onReject: (appointmentId: string) => Promise<void>;
}

export function PendingRequestsInbox({
  pendingAppointments,
  clinicSettings,
  onConfirm,
  onReschedule,
  onReject,
}: PendingRequestsInboxProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  if (pendingAppointments.length === 0) {
    return null;
  }

  async function runAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="pending-inbox" aria-label="Solicitudes pendientes de confirmación">
      <div className="pending-inbox-header">
        <div className="pending-inbox-title">
          <BellRing size={17} color="#b45309" />
          <strong>Solicitudes pendientes por confirmar ({pendingAppointments.length})</strong>
        </div>
        <span className="field-hint">
          Revisa la hora o muévela en el calendario y envía la confirmación al paciente.
        </span>
      </div>

      <div className="pending-inbox-list">
        {pendingAppointments.map((appt) => {
          const isBusy = busyId === appt.id;
          const waUrl = buildPatientWhatsAppConfirmationUrl(appt, clinicSettings);
          return (
            <article key={appt.id} className="pending-item">
              <div className="pending-item-info">
                <div className="appointment-top">
                  <strong style={{ fontSize: '0.94rem' }}>{appt.patientName}</strong>
                  <span className="badge badge-pendiente">Pendiente</span>
                  <span className="pending-slot-tag tabular">
                    <Calendar size={12} /> {formatShortDate(appt.date)} · <Clock size={12} /> {appt.time}
                  </span>
                  <span className="field-hint">{appt.specialtyName}</span>
                </div>
                <div className="appointment-details" style={{ fontSize: '0.8rem' }}>
                  {appt.patientPhone && (
                    <span className="appointment-detail-item tabular">
                      <Phone size={12} /> {appt.patientPhone}
                    </span>
                  )}
                  {appt.patientEmail && (
                    <span className="appointment-detail-item">
                      <Mail size={12} /> {appt.patientEmail}
                    </span>
                  )}
                  <span className="field-hint">Motivo: {appt.reason}</span>
                </div>
              </div>

              <div className="pending-item-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isBusy}
                  onClick={() => void runAction(appt.id, () => onConfirm(appt))}
                >
                  <CheckCircle2 size={14} />
                  Confirmar
                </button>
                {waUrl && (
                  <button
                    type="button"
                    className="btn btn-whatsapp btn-sm"
                    disabled={isBusy}
                    onClick={() => void runAction(appt.id, () => onConfirm(appt, 'whatsapp'))}
                  >
                    <MessageCircle size={14} />
                    Confirmar + WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isBusy}
                  onClick={() => void runAction(appt.id, () => onConfirm(appt, 'gcal'))}
                >
                  <CalendarCheck2 size={14} />
                  Confirmar + GCal
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isBusy}
                  onClick={() => onReschedule(appt)}
                >
                  <RefreshCw size={13} />
                  Cambiar hora
                </button>
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  disabled={isBusy}
                  onClick={() => void runAction(appt.id, () => onReject(appt.id))}
                >
                  <Ban size={13} />
                  Rechazar
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
