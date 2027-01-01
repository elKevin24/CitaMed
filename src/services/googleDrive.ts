import { clearDriveFileToken, requestDriveFileToken } from './googleAuth';

const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink';
const MAX_EXAM_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface DriveUploadedFile {
  id: string;
  name: string;
  webViewLink: string;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Protect against spreadsheet formula injection (=, +, -, @)
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM so Excel / Sheets render Spanish accents cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadRowsAsCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function multipartDriveUpload(
  metadata: Record<string, unknown>,
  blob: Blob
): Promise<DriveUploadedFile> {
  const token = await requestDriveFileToken();
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob);

  const res = await fetch(DRIVE_UPLOAD_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  if (res.status === 401) {
    clearDriveFileToken();
    throw new Error('Tu sesión de Google Drive expiró. Intenta nuevamente.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`No se pudo subir a Google Drive (${res.status}). ${text.slice(0, 140)}`);
  }

  const data = (await res.json()) as Partial<DriveUploadedFile>;
  if (!data.id || !data.webViewLink) {
    throw new Error('Google Drive no devolvió el enlace del archivo.');
  }
  return {
    id: data.id,
    name: data.name || String(metadata.name || 'archivo'),
    webViewLink: data.webViewLink,
  };
}

export async function uploadExamFileToDrive(file: File, label?: string): Promise<DriveUploadedFile> {
  if (!file || file.size === 0) {
    throw new Error('Selecciona un archivo válido.');
  }
  if (file.size > MAX_EXAM_FILE_BYTES) {
    throw new Error('El archivo supera el límite de 10 MB.');
  }
  const cleanLabel = (label || '').trim().replace(/[\\/:*?"<>|]/g, '-');
  const fileName = cleanLabel ? `${cleanLabel} — ${file.name}` : file.name;
  return multipartDriveUpload(
    {
      name: fileName,
      description: 'Examen clínico adjuntado desde CitaMed',
    },
    file
  );
}

export async function exportRowsAsGoogleSheet(
  title: string,
  headers: string[],
  rows: unknown[][]
): Promise<DriveUploadedFile> {
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  return multipartDriveUpload(
    {
      name: title.trim() || 'Exportación CitaMed',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      description: 'Respaldo generado desde CitaMed',
    },
    blob
  );
}
