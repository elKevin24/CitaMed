import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import type { ClinicalEncounter } from '../types';

interface VitalsChartProps {
  encounters: ClinicalEncounter[];
}

interface DataPoint {
  dateLabel: string;
  fullDate: string;
  value: number;
}

interface SingleChartProps {
  title: string;
  unit: string;
  color: string;
  points: DataPoint[];
  secondaryColor?: string;
  secondaryLabel?: string;
  primaryLabel?: string;
  secondaryPoints?: DataPoint[];
}

function formatShortDate(iso: string): string {
  const [y, m, d] = (iso || '').split('-');
  if (!y || !m || !d) return iso || '—';
  return `${d}/${m}`;
}

function SingleLineChart({
  title,
  unit,
  color,
  points,
  secondaryColor,
  secondaryLabel,
  primaryLabel,
  secondaryPoints,
}: SingleChartProps) {
  const width = 320;
  const height = 128;
  const padL = 34;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allValues = [
    ...points.map((p) => p.value),
    ...(secondaryPoints ? secondaryPoints.map((p) => p.value) : []),
  ].filter((v) => Number.isFinite(v));

  if (points.length === 0 || allValues.length === 0) {
    return null;
  }

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const padding = rawMax === rawMin ? Math.max(2, Math.abs(rawMax) * 0.1) : (rawMax - rawMin) * 0.18;
  const minVal = Math.max(0, Math.floor((rawMin - padding) * 10) / 10);
  const maxVal = Math.ceil((rawMax + padding) * 10) / 10;
  const span = maxVal - minVal || 1;

  const xAt = (idx: number, total: number) =>
    total <= 1 ? padL + innerW / 2 : padL + (idx / (total - 1)) * innerW;
  const yAt = (val: number) => padT + innerH - ((val - minVal) / span) * innerH;

  const buildPath = (pts: DataPoint[]) =>
    pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xAt(idx, pts.length).toFixed(1)} ${yAt(p.value).toFixed(1)}`)
      .join(' ');

  const latest = points[points.length - 1];
  const latestSecondary = secondaryPoints && secondaryPoints.length > 0 ? secondaryPoints[secondaryPoints.length - 1] : null;
  const delta = points.length >= 2 ? latest.value - points[points.length - 2].value : null;

  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: 12,
        padding: '12px 14px',
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
        <div style={{ fontWeight: 600, fontSize: 13, color: '#0f172a' }}>{title}</div>
        <div style={{ fontSize: 13, fontWeight: 700, color }}>
          {latest.value}
          {latestSecondary ? `/${latestSecondary.value}` : ''} <span style={{ fontWeight: 500, fontSize: 11, color: '#64748b' }}>{unit}</span>
          {delta !== null && !latestSecondary && (
            <span
              style={{
                marginLeft: 6,
                fontSize: 11,
                fontWeight: 600,
                color: delta === 0 ? '#64748b' : delta > 0 ? '#b45309' : '#0f766e',
              }}
            >
              {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label={`Gráfica de ${title} (${points.length} registros)`}
      >
        {[0, 0.5, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          const labelVal = minVal + span * t;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#f1f5f9" strokeWidth={1} />
              <text x={padL - 5} y={y + 3} textAnchor="end" fontSize={9.5} fill="#94a3b8">
                {Number.isInteger(labelVal) ? labelVal : labelVal.toFixed(1)}
              </text>
            </g>
          );
        })}

        {points.length >= 2 && (
          <path d={buildPath(points)} fill="none" stroke={color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
        )}
        {secondaryPoints && secondaryPoints.length >= 2 && secondaryColor && (
          <path
            d={buildPath(secondaryPoints)}
            fill="none"
            stroke={secondaryColor}
            strokeWidth={2}
            strokeDasharray="4 3"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.map((p, idx) => (
          <g key={`p-${p.fullDate}-${idx}`}>
            <circle cx={xAt(idx, points.length)} cy={yAt(p.value)} r={3.5} fill="#ffffff" stroke={color} strokeWidth={2}>
              <title>
                {primaryLabel ? `${primaryLabel}: ` : ''}
                {p.value} {unit} ({p.fullDate})
              </title>
            </circle>
            {(points.length <= 6 || idx === 0 || idx === points.length - 1) && (
              <text
                x={xAt(idx, points.length)}
                y={height - 6}
                textAnchor="middle"
                fontSize={9.5}
                fill="#64748b"
              >
                {p.dateLabel}
              </text>
            )}
          </g>
        ))}

        {secondaryPoints &&
          secondaryColor &&
          secondaryPoints.map((p, idx) => (
            <circle
              key={`s-${p.fullDate}-${idx}`}
              cx={xAt(idx, secondaryPoints.length)}
              cy={yAt(p.value)}
              r={3}
              fill="#ffffff"
              stroke={secondaryColor}
              strokeWidth={2}
            >
              <title>
                {secondaryLabel ? `${secondaryLabel}: ` : ''}
                {p.value} {unit} ({p.fullDate})
              </title>
            </circle>
          ))}
      </svg>

      {secondaryPoints && secondaryLabel && primaryLabel && (
        <div style={{ display: 'flex', gap: 12, fontSize: 11, color: '#64748b', marginTop: 4 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: color, display: 'inline-block' }} />
            {primaryLabel}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: secondaryColor, display: 'inline-block' }} />
            {secondaryLabel}
          </span>
        </div>
      )}
    </div>
  );
}

export function VitalsChart({ encounters }: VitalsChartProps) {
  const series = useMemo(() => {
    const sorted = [...encounters].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const weight: DataPoint[] = [];
    const systolic: DataPoint[] = [];
    const diastolic: DataPoint[] = [];
    const glucose: DataPoint[] = [];
    const spo2: DataPoint[] = [];

    for (const enc of sorted) {
      const v = enc.vitals;
      if (!v) continue;
      const dateLabel = formatShortDate(enc.date);
      if (typeof v.weightKg === 'number' && Number.isFinite(v.weightKg) && v.weightKg > 0) {
        weight.push({ dateLabel, fullDate: enc.date, value: v.weightKg });
      }
      if (typeof v.bloodPressure === 'string') {
        const match = v.bloodPressure.trim().match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
        if (match) {
          const sys = Number(match[1]);
          const dia = Number(match[2]);
          if (Number.isFinite(sys) && Number.isFinite(dia) && sys > 0 && dia > 0) {
            systolic.push({ dateLabel, fullDate: enc.date, value: sys });
            diastolic.push({ dateLabel, fullDate: enc.date, value: dia });
          }
        }
      }
      if (typeof v.glucoseMgDl === 'number' && Number.isFinite(v.glucoseMgDl) && v.glucoseMgDl > 0) {
        glucose.push({ dateLabel, fullDate: enc.date, value: v.glucoseMgDl });
      }
      if (typeof v.oxygenSatPct === 'number' && Number.isFinite(v.oxygenSatPct) && v.oxygenSatPct > 0) {
        spo2.push({ dateLabel, fullDate: enc.date, value: v.oxygenSatPct });
      }
    }

    return { weight, systolic, diastolic, glucose, spo2 };
  }, [encounters]);

  const hasAny =
    series.weight.length > 0 ||
    series.systolic.length > 0 ||
    series.glucose.length > 0 ||
    series.spo2.length > 0;

  if (!hasAny) {
    return (
      <div
        style={{
          background: '#f8fafc',
          border: '1px dashed #cbd5e1',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          color: '#64748b',
          fontSize: 13,
        }}
      >
        <Activity size={16} style={{ flexShrink: 0 }} />
        <span>Registra signos vitales (peso, presión, glucosa o SpO₂) para ver la gráfica de evolución.</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#0f172a' }}>
        <Activity size={15} color="#0f766e" style={{ flexShrink: 0 }} />
        <span>Evolución de signos vitales</span>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
          gap: 12,
        }}
      >
        {series.weight.length > 0 && (
          <SingleLineChart title="Peso" unit="kg" color="#0f766e" points={series.weight} primaryLabel="Peso" />
        )}
        {series.systolic.length > 0 && (
          <SingleLineChart
            title="Presión arterial"
            unit="mmHg"
            color="#dc2626"
            secondaryColor="#2563eb"
            primaryLabel="Sistólica"
            secondaryLabel="Diastólica"
            points={series.systolic}
            secondaryPoints={series.diastolic}
          />
        )}
        {series.glucose.length > 0 && (
          <SingleLineChart title="Glucosa" unit="mg/dL" color="#d97706" points={series.glucose} primaryLabel="Glucosa" />
        )}
        {series.spo2.length > 0 && (
          <SingleLineChart title="Saturación SpO₂" unit="%" color="#0284c7" points={series.spo2} primaryLabel="SpO₂" />
        )}
      </div>
    </div>
  );
}
