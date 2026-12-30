import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Calendar, Clock, ExternalLink, LogIn, Stethoscope, X } from 'lucide-react';
import type { Specialty } from '../types';
import { formatLongDate } from '../utils/schedule';

interface BookingModalProps {
  specialty: Specialty;
  date: string;
  time: string;
  user: User | null;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
  onSignIn: () => Promise<User | null>;
  onClose: () => void;
  onConfirm: (payload: {
    patientName: string;
    patientPhone: string;
    reason: string;
  }) => Promise<void>;
}

export function BookingModal({
  specialty,
  date,
  time,
  user,
  authError,
  showOpenInBrowser,
  standaloneUrl,
  onSignIn,
  onClose,
  onConfirm,
}: BookingModalProps) {
  const [patientName, setPatientName] = useState(user?.displayName || '');
  const [patientPhone, setPatientPhone] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !patientName) {
      setPatientName(user.displayName);
    }
  }, [user, patientName]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = patientName.trim();
    const trimmedPhone = patientPhone.trim();
    const trimmedReason = reason.trim();

    if (user && trimmedName.length < 2) {
      setError('Por favor ingresa tu nombre completo.');
      return;
    }
    if (trimmedReason.length < 3) {
      setError('Describe brevemente el motivo de tu consulta.');
      return;
    }

    setSubmitting(true);
    try {
      let activeUser = user;
      if (!activeUser) {
        activeUser = await onSignIn();
        if (!activeUser) {
          setSubmitting(false);
          return;
        }
      }
      const finalName = trimmedName.length >= 2 ? trimmedName : activeUser.displayName || 'Paciente';
      await onConfirm({
        patientName: finalName,
        patientPhone: trimmedPhone,
        reason: trimmedReason,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible completar tu reserva.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal">
        <div className="modal-header">
          <h3 id="booking-modal-title">Reservar cita médica</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar ventana"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="booking-summary">
              <div className="booking-summary-title">{specialty.name}</div>
              <div className="booking-summary-meta">
                <Stethoscope size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                {specialty.doctorName}
              </div>
              <div className="booking-summary-meta tabular">
                <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                {formatLongDate(date)} ·{' '}
                <Clock size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 3 }} />
                {time} ({specialty.durationMinutes} min)
              </div>
            </div>

            {!user && (
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                <div>
                  <strong>Inicio de sesión requerido para confirmar:</strong> al confirmar tu reserva se abrirá Google Sign-In para vincular la cita de forma privada a tu cuenta.
                </div>
              </div>
            )}

            {(error || authError) && (
              <div className="alert alert-error" role="alert" style={{ marginBottom: 0 }}>
                <div>
                  <div>{error || authError}</div>
                  {showOpenInBrowser && (
                    <a
                      href={standaloneUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ marginTop: '0.55rem' }}
                    >
                      <ExternalLink size={14} />
                      Abrir en navegador para iniciar sesión
                    </a>
                  )}
                </div>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="patient-name" className="field-label">
                Nombre completo del paciente
              </label>
              <input
                id="patient-name"
                type="text"
                className="input"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder={user ? 'Ej. María López García' : 'Opcional (se tomará de tu cuenta de Google)'}
                maxLength={100}
                required={Boolean(user)}
              />
            </div>

            <div className="field-group">
              <label htmlFor="patient-phone" className="field-label">
                Teléfono de contacto <span className="field-hint">(opcional)</span>
              </label>
              <input
                id="patient-phone"
                type="tel"
                className="input"
                value={patientPhone}
                onChange={(e) => setPatientPhone(e.target.value)}
                placeholder="Ej. +502 5555-1234"
                maxLength={30}
              />
            </div>

            <div className="field-group">
              <label htmlFor="appointment-reason" className="field-label">
                Motivo de la consulta
              </label>
              <textarea
                id="appointment-reason"
                className="textarea"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej. Chequeo general anual, seguimiento de presión arterial..."
                maxLength={300}
                required
              />
              <span className="field-hint">{reason.length}/300 caracteres · Información visible solo para ti y el médico.</span>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button id="confirm-booking-btn" type="submit" className="btn btn-primary" disabled={submitting}>
              {!user && <LogIn size={16} />}
              {submitting
                ? 'Confirmando...'
                : user
                ? 'Confirmar cita'
                : 'Iniciar sesión con Google y reservar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
