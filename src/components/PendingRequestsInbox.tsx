import { useState } from 'react';
import {
  AlertTriangle,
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
import type { Appointment, ClinicSettings, Specialty } from '../types';
import { formatShortDate } from '../utils/schedule';
import {
  buildEmergencyClosureWhatsAppUrl,
  buildPatientEmailConfirmationUrl,
  buildPatientWhatsAppConfirmationUrl,
} from '../utils/whatsapp';

interface PendingRequestsInboxProps {
  pendingAppointments: Appointment[];
  rescheduleQueue: Appointment[];
  specialties: Specialty[];
  clinicSettings: ClinicSettings;
  onConfirm: (appointment: Appointment, afterAction?: 'whatsapp' | 'gcal') => Promise<void>;
  onReschedule: (appointment: Appointment) => void;
  onReject: (appointmentId: string) => Promise<void>;
}

export function PendingRequestsInbox({
  pendingAppointments,
  rescheduleQueue,
  specialties,
  clinicSettings,
  onConfirm,
  onReschedule,
  onReject,
}: PendingRequestsInboxProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const combined = [
    ...rescheduleQueue.map((a) => ({ appt: a, kind: 'reschedule' as const })),
    ...pendingAppointments
      .filter((p) => !rescheduleQueue.some((r) => r.id === p.id))
      .map((a) => ({ appt: a, kind: 'pending' as const })),
  ];

  if (combined.length === 0) return null;

  async function runAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="pending-inbox" aria-label="Solicitudes pendientes y citas por reprogramar">
      <div className="pending-inbox-header">
        <div className="pending-inbox-title">
          {rescheduleQueue.length > 0 ? (
            <AlertTriangle size={17} color="#b45309" />
          ) : (
            <BellRing size={17} color="#b45309" />
          )}
          <strong>
            Por atender: {pendingAppointments.length} solicitud(es) nueva(s)
            {rescheduleQueue.length > 0 ? ` · ${rescheduleQueue.length} por reprogramar` : ''}
          </strong>
        </div>
        <span className="field-hint">
          Confirma, reagenda o avisa al paciente por WhatsApp / Google Calendar.
        </span>
      </div>

      <div className="pending-inbox-list">
        {combined.map(({ appt, kind }) => {
          const isBusy = busyId === appt.id;
          const duration = specialties.find((s) => s.id === appt.specialtyId)?.durationMinutes || 30;
          const waUrl =
            kind === 'reschedule'
              ? buildEmergencyClosureWhatsAppUrl(
                  appt,
                  clinicSettings,
                  appt.closureReason || 'Imprevisto del médico'
                )
              : buildPatientWhatsAppConfirmationUrl(appt, clinicSettings, duration);
          const emailUrl =
            kind === 'pending'
              ? buildPatientEmailConfirmationUrl(appt, clinicSettings, duration)
              : null;

          return (
            <article key={appt.id} className="pending-item">
              <div className="pending-item-info">
                <div className="appointment-top">
                  <strong style={{ fontSize: '0.94rem' }}>{appt.patientName}</strong>
                  {kind === 'reschedule' ? (
                    <span className="badge badge-reschedule">Por reprogramar</span>
                  ) : (
                    <span className="badge badge-pendiente">Pendiente</span>
                  )}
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
                  <span className="field-hint">
                    {kind === 'reschedule' && appt.closureReason
                      ? `Motivo cierre: ${appt.closureReason}`
                      : `Motivo: ${appt.reason}`}
                  </span>
                </div>
              </div>

              <div className="pending-item-actions">
                {kind === 'pending' && (
                  <>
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
                      {appt.patientEmail ? 'Confirmar + GCal (correo)' : 'Confirmar + GCal'}
                    </button>
                    {emailUrl && (
                      <a href={emailUrl} className="btn btn-secondary btn-sm">
                        <Mail size={14} />
                        Correo
                      </a>
                    )}
                  </>
                )}
                {kind === 'reschedule' && waUrl && (
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-whatsapp btn-sm"
                  >
                    <MessageCircle size={14} />
                    Avisar por WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isBusy}
                  onClick={() => onReschedule(appt)}
                >
                  <RefreshCw size={13} />
                  {kind === 'reschedule' ? 'Reprogramar' : 'Cambiar hora'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger-soft btn-sm"
                  disabled={isBusy}
                  onClick={() => void runAction(appt.id, () => onReject(appt.id))}
                >
                  <Ban size={13} />
                  Cancelar
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
