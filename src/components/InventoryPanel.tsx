import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Download,
  FileSpreadsheet,
  History,
  Package,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  createInventoryItem,
  createInventoryMovement,
  listInventoryItems,
  listInventoryMovements,
  reverseInventoryMovement,
} from '../api';
import { downloadRowsAsCsv, exportRowsAsGoogleSheet } from '../services/googleDrive';
import type {
  InventoryCategory,
  InventoryItem,
  InventoryMovement,
  InventoryUnit,
  Specialty,
  UserProfile,
} from '../types';
import { getTodayIso } from '../utils/schedule';

interface InventoryPanelProps {
  profile: UserProfile;
  visibleSpecialties: Specialty[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const CATEGORY_LABELS: Record<InventoryCategory, string> = {
  medicamento: 'Medicamento',
  insumo: 'Insumo clínico',
  laboratorio: 'Laboratorio',
  otro: 'Otro',
};

const MOVEMENT_LABELS: Record<InventoryMovement['type'], string> = {
  entrada: 'Entrada',
  consumo_consulta: 'Consumo consulta',
  dispensacion_receta: 'Dispensación receta',
  ajuste: 'Ajuste manual',
  anulacion: 'Anulación',
};

function getExpirationState(dateIso: string): 'ok' | 'soon' | 'expired' | 'none' {
  if (!dateIso) return 'none';
  const today = getTodayIso();
  if (dateIso < today) return 'expired';
  const diffDays = Math.round(
    (new Date(`${dateIso}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86_400_000
  );
  if (diffDays <= 60) return 'soon';
  return 'ok';
}

export function InventoryPanel({ profile, visibleSpecialties, onNotify }: InventoryPanelProps) {
  const canAdjustOrReverse = profile.isAdmin || profile.role === 'medico' || profile.role === 'enfermeria';

  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<'all' | 'low' | 'expiring'>('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newScope, setNewScope] = useState('general');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<InventoryCategory>('medicamento');
  const [newUnit, setNewUnit] = useState<InventoryUnit>('unidad');
  const [newSku, setNewSku] = useState('');
  const [newStock, setNewStock] = useState('0');
  const [newMin, setNewMin] = useState('5');
  const [newBatch, setNewBatch] = useState('');
  const [newExp, setNewExp] = useState('');
  const [creating, setCreating] = useState(false);

  const [moveItem, setMoveItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<'entrada' | 'consumo_consulta' | 'dispensacion_receta' | 'ajuste'>('entrada');
  const [moveDirection, setMoveDirection] = useState<'in' | 'out'>('out');
  const [moveQty, setMoveQty] = useState('1');
  const [moveReason, setMoveReason] = useState('');
  const [moveBatch, setMoveBatch] = useState('');
  const [moveExp, setMoveExp] = useState('');
  const [moving, setMoving] = useState(false);

  const [kardexItem, setKardexItem] = useState<InventoryItem | null>(null);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [loadingKardex, setLoadingKardex] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listInventoryItems(scopeFilter === 'all' ? undefined : scopeFilter);
      setItems(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el inventario.');
    } finally {
      setLoading(false);
    }
  }, [scopeFilter]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  async function openKardex(item: InventoryItem) {
    setKardexItem(item);
    setLoadingKardex(true);
    try {
      const list = await listInventoryMovements(item.id);
      setMovements(list);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo cargar el Kardex.');
    } finally {
      setLoadingKardex(false);
    }
  }

  function scopeLabel(scope: string): string {
    if (scope === 'general') return 'General clínica';
    return visibleSpecialties.find((s) => s.id === scope)?.name || scope;
  }

  const kpis = useMemo(() => {
    let low = 0;
    let expiring = 0;
    let expired = 0;
    for (const item of items) {
      if (item.currentStock <= item.minStock) low += 1;
      const exp = getExpirationState(item.nextExpirationDate);
      if (exp === 'soon') expiring += 1;
      if (exp === 'expired') expired += 1;
    }
    return { total: items.length, low, expiring: expiring + expired, expired };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (alertFilter === 'low' && item.currentStock > item.minStock) return false;
      if (alertFilter === 'expiring') {
        const exp = getExpirationState(item.nextExpirationDate);
        if (exp !== 'soon' && exp !== 'expired') return false;
      }
      if (!q) return true;
      return `${item.name} ${item.sku} ${item.activeBatch}`.toLowerCase().includes(q);
    });
  }, [items, alertFilter, search]);

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await createInventoryItem({
        scope: newScope,
        name: newName.trim(),
        category: newCategory,
        unit: newUnit,
        sku: newSku.trim(),
        currentStock: Number(newStock),
        minStock: Number(newMin),
        activeBatch: newBatch.trim(),
        nextExpirationDate: newExp,
      });
      setShowNewModal(false);
      setNewName('');
      setNewSku('');
      setNewStock('0');
      setNewMin('5');
      setNewBatch('');
      setNewExp('');
      onNotify('success', 'Artículo agregado al inventario.');
      await loadItems();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo agregar el artículo.');
    } finally {
      setCreating(false);
    }
  }

  async function handleMoveSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!moveItem) return;
    setMoving(true);
    try {
      await createInventoryMovement({
        itemId: moveItem.id,
        type: moveType,
        direction: moveType === 'ajuste' ? moveDirection : undefined,
        quantity: Number(moveQty),
        reason: moveReason.trim(),
        batchNumber: moveBatch.trim(),
        expirationDate: moveExp,
      });
      setMoveItem(null);
      setMoveQty('1');
      setMoveReason('');
      setMoveBatch('');
      setMoveExp('');
      onNotify('success', 'Movimiento registrado en Kardex.');
      await loadItems();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo registrar el movimiento.');
    } finally {
      setMoving(false);
    }
  }

  const [reverseTarget, setReverseTarget] = useState<InventoryMovement | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [exporting, setExporting] = useState(false);

  function buildInventoryExportData() {
    const headers = [
      'SKU',
      'Nombre',
      'Categoría',
      'Bodega',
      'Stock actual',
      'Stock mínimo',
      'Unidad',
      'Lote',
      'Vencimiento',
      'Estado',
    ];
    const rows = filteredItems.map((it) => [
      it.sku || '',
      it.name,
      it.category,
      it.scope === 'general' ? 'General' : it.scope,
      it.currentStock,
      it.minStock,
      it.unit,
      it.activeBatch || '',
      it.nextExpirationDate || '',
      it.currentStock <= it.minStock ? 'Stock bajo' : 'OK',
    ]);
    return { headers, rows };
  }

  async function handleExportSheets() {
    if (filteredItems.length === 0) {
      onNotify('error', 'No hay artículos para exportar.');
      return;
    }
    setExporting(true);
    try {
      const { headers, rows } = buildInventoryExportData();
      const file = await exportRowsAsGoogleSheet(`CitaMed Inventario ${getTodayIso()}`, headers, rows);
      onNotify('success', `Inventario exportado a Google Sheets: ${file.name}`);
      window.open(file.webViewLink, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo exportar a Google Sheets.');
    } finally {
      setExporting(false);
    }
  }

  function handleExportCsv() {
    if (filteredItems.length === 0) {
      onNotify('error', 'No hay artículos para descargar.');
      return;
    }
    const { headers, rows } = buildInventoryExportData();
    downloadRowsAsCsv(`citamed-inventario-${getTodayIso()}.csv`, headers, rows);
    onNotify('success', 'Archivo CSV descargado.');
  }

  async function confirmReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget) return;
    if (reverseReason.trim().length < 3) {
      onNotify('error', 'Indica el motivo de la anulación (mínimo 3 caracteres).');
      return;
    }
    setReversingId(reverseTarget.id);
    try {
      await reverseInventoryMovement(reverseTarget.id, reverseReason.trim());
      onNotify('success', 'Movimiento anulado y stock restaurado en Kardex.');
      setReverseTarget(null);
      setReverseReason('');
      if (kardexItem) {
        const list = await listInventoryMovements(kardexItem.id);
        setMovements(list);
      }
      await loadItems();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'No se pudo anular el movimiento.');
    } finally {
      setReversingId(null);
    }
  }

  return (
    <div>
      <div className="kpi-row tabular">
        <div className="kpi-card">
          <div className="kpi-label">Artículos</div>
          <div className="kpi-value">{kpis.total}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Stock bajo</div>
          <div className="kpi-value" style={{ color: kpis.low > 0 ? '#b45309' : undefined }}>{kpis.low}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Por vencer / Vencidos</div>
          <div className="kpi-value" style={{ color: kpis.expiring > 0 ? '#b91c1c' : undefined }}>{kpis.expiring}</div>
        </div>
      </div>

      <div className="card">
        <div className="batch-bar" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="field-group" style={{ minWidth: 190 }}>
            <label htmlFor="inv-scope" className="field-label">Bodega</label>
            <select id="inv-scope" className="select" value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)}>
              <option value="all">Todas mis bodegas</option>
              <option value="general">General del consultorio</option>
              {visibleSpecialties.map((s) => (
                <option key={s.id} value={s.id}>Privada: {s.name}</option>
              ))}
            </select>
          </div>
          <div className="field-group" style={{ flex: 1, minWidth: 180 }}>
            <label htmlFor="inv-search" className="field-label">Buscar medicamento / lote / SKU</label>
            <input
              id="inv-search"
              type="text"
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ej. Amoxicilina, jeringa, lote..."
            />
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={exporting || filteredItems.length === 0}
              onClick={() => void handleExportSheets()}
              title="Exportar vista actual a una hoja de cálculo en Google Drive"
            >
              <FileSpreadsheet size={15} /> {exporting ? 'Exportando...' : 'Sheets'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={filteredItems.length === 0}
              onClick={handleExportCsv}
              title="Descargar inventario como CSV"
            >
              <Download size={15} /> CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setShowNewModal(true)}>
              <Plus size={16} /> Nuevo artículo
            </button>
          </div>
        </div>

        <div className="admin-status-bar" style={{ marginBottom: '1rem' }}>
          <button type="button" className={`btn btn-sm ${alertFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAlertFilter('all')}>
            Todos ({kpis.total})
          </button>
          <button type="button" className={`btn btn-sm ${alertFilter === 'low' ? 'btn-danger-soft' : 'btn-secondary'}`} onClick={() => setAlertFilter('low')}>
            Stock bajo ({kpis.low})
          </button>
          <button type="button" className={`btn btn-sm ${alertFilter === 'expiring' ? 'btn-danger-soft' : 'btn-secondary'}`} onClick={() => setAlertFilter('expiring')}>
            Vence pronto / Vencido ({kpis.expiring})
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertTriangle size={16} />
              <span>{error}</span>
            </div>
          </div>
        )}

        {loading ? (
          <div className="skeleton-grid">
            <div className="skeleton-box" />
            <div className="skeleton-box" />
            <div className="skeleton-box" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="empty-state" style={{ borderStyle: 'solid' }}>
            <Package size={28} color="var(--text-muted)" />
            <h3>Sin artículos en este filtro</h3>
            <p>Registra medicamentos o insumos para controlar stock, lotes y movimientos en Kardex.</p>
          </div>
        ) : (
          <div className="appointments-stack">
            {filteredItems.map((item) => {
              const isLow = item.currentStock <= item.minStock;
              const expState = getExpirationState(item.nextExpirationDate);
              return (
                <article key={item.id} className="appointment-row">
                  <div className="appointment-main">
                    <div className="appointment-top">
                      <strong style={{ fontSize: '0.96rem' }}>{item.name}</strong>
                      <span className="badge badge-channel">{scopeLabel(item.scope)}</span>
                      <span className="badge badge-series">{CATEGORY_LABELS[item.category]}</span>
                      {isLow && <span className="badge badge-pendiente">Stock bajo</span>}
                      {expState === 'expired' && <span className="badge badge-cancelada">Vencido</span>}
                      {expState === 'soon' && <span className="badge badge-reschedule">Vence pronto</span>}
                    </div>
                    <div className="appointment-details tabular" style={{ fontSize: '0.84rem' }}>
                      <span>
                        <strong>Stock:</strong> {item.currentStock} {item.unit}(s)
                      </span>
                      <span>
                        <strong>Mínimo:</strong> {item.minStock}
                      </span>
                      {item.sku && <span>SKU: {item.sku}</span>}
                      {item.activeBatch && <span>Lote: {item.activeBatch}</span>}
                      {item.nextExpirationDate && <span>Vence: {item.nextExpirationDate}</span>}
                    </div>
                  </div>

                  <div className="appointment-actions">
                    <div className="admin-status-bar">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setMoveItem(item);
                          setMoveType('entrada');
                          setMoveQty('1');
                          setMoveReason('Compra / ingreso a bodega');
                          setMoveBatch(item.activeBatch || '');
                          setMoveExp(item.nextExpirationDate || '');
                        }}
                      >
                        <ArrowDownCircle size={14} /> Entrada
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setMoveItem(item);
                          setMoveType('consumo_consulta');
                          setMoveQty('1');
                          setMoveReason('Uso en consulta clínica');
                          setMoveBatch('');
                          setMoveExp('');
                        }}
                      >
                        <ArrowUpCircle size={14} /> Salida
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openKardex(item)}>
                        <History size={14} /> Kardex
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {showNewModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && !creating && setShowNewModal(false)}>
          <div className="modal" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h3>Nuevo artículo de inventario</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowNewModal(false)} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateItem}>
              <div className="modal-body">
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-item-scope" className="field-label">Bodega</label>
                    <select id="new-item-scope" className="select" value={newScope} onChange={(e) => setNewScope(e.target.value)}>
                      <option value="general">General del consultorio</option>
                      {visibleSpecialties.map((s) => (
                        <option key={s.id} value={s.id}>Privada: {s.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-item-cat" className="field-label">Categoría</label>
                    <select id="new-item-cat" className="select" value={newCategory} onChange={(e) => setNewCategory(e.target.value as InventoryCategory)}>
                      <option value="medicamento">Medicamento</option>
                      <option value="insumo">Insumo clínico</option>
                      <option value="laboratorio">Laboratorio</option>
                      <option value="otro">Otro</option>
                    </select>
                  </div>
                </div>
                <div className="field-group">
                  <label htmlFor="new-item-name" className="field-label">Nombre</label>
                  <input id="new-item-name" type="text" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ej. Amoxicilina 500 mg" required />
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-item-unit" className="field-label">Unidad</label>
                    <select id="new-item-unit" className="select" value={newUnit} onChange={(e) => setNewUnit(e.target.value as InventoryUnit)}>
                      <option value="unidad">Unidad</option>
                      <option value="tableta">Tableta</option>
                      <option value="blister">Blíster</option>
                      <option value="caja">Caja</option>
                      <option value="frasco">Frasco</option>
                      <option value="ampolla">Ampolla</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-item-sku" className="field-label">SKU / Código <span className="field-hint">(opcional)</span></label>
                    <input id="new-item-sku" type="text" className="input" value={newSku} onChange={(e) => setNewSku(e.target.value)} />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-item-stock" className="field-label">Stock inicial</label>
                    <input id="new-item-stock" type="number" min={0} className="input" value={newStock} onChange={(e) => setNewStock(e.target.value)} required />
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-item-min" className="field-label">Stock mínimo (alerta)</label>
                    <input id="new-item-min" type="number" min={0} className="input" value={newMin} onChange={(e) => setNewMin(e.target.value)} required />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="new-item-batch" className="field-label">Lote <span className="field-hint">(opcional)</span></label>
                    <input id="new-item-batch" type="text" className="input" value={newBatch} onChange={(e) => setNewBatch(e.target.value)} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="new-item-exp" className="field-label">Vencimiento <span className="field-hint">(opcional)</span></label>
                    <input id="new-item-exp" type="date" className="input" value={newExp} onChange={(e) => setNewExp(e.target.value)} />
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowNewModal(false)} disabled={creating}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={creating}>{creating ? 'Guardando...' : 'Guardar artículo'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {moveItem && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && !moving && setMoveItem(null)}>
          <div className="modal" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>Movimiento Kardex · {moveItem.name}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMoveItem(null)} aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleMoveSubmit}>
              <div className="modal-body">
                <div className="booking-summary">
                  <strong>Stock actual:</strong> {moveItem.currentStock} {moveItem.unit}(s) · {scopeLabel(moveItem.scope)}
                </div>
                <div className="form-row-2">
                  <div className="field-group">
                    <label htmlFor="move-type" className="field-label">Tipo</label>
                    <select id="move-type" className="select" value={moveType} onChange={(e) => setMoveType(e.target.value as typeof moveType)}>
                      <option value="entrada">Entrada (compra)</option>
                      <option value="consumo_consulta">Consumo en consulta</option>
                      <option value="dispensacion_receta">Dispensación a paciente</option>
                      {canAdjustOrReverse && <option value="ajuste">Ajuste manual</option>}
                    </select>
                  </div>
                  <div className="field-group">
                    <label htmlFor="move-qty" className="field-label">Cantidad</label>
                    <input id="move-qty" type="number" min={1} className="input" value={moveQty} onChange={(e) => setMoveQty(e.target.value)} required />
                  </div>
                </div>
                {moveType === 'ajuste' && (
                  <div className="field-group">
                    <span className="field-label">Dirección del ajuste</span>
                    <div className="admin-status-bar">
                      <button type="button" className={`btn btn-sm ${moveDirection === 'in' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setMoveDirection('in')}>Sumar (+)</button>
                      <button type="button" className={`btn btn-sm ${moveDirection === 'out' ? 'btn-danger-soft' : 'btn-secondary'}`} onClick={() => setMoveDirection('out')}>Restar (-)</button>
                    </div>
                  </div>
                )}
                {moveType === 'entrada' && (
                  <div className="form-row-2">
                    <div className="field-group">
                      <label htmlFor="move-batch" className="field-label">Lote</label>
                      <input id="move-batch" type="text" className="input" value={moveBatch} onChange={(e) => setMoveBatch(e.target.value)} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="move-exp" className="field-label">Vencimiento</label>
                      <input id="move-exp" type="date" className="input" value={moveExp} onChange={(e) => setMoveExp(e.target.value)} />
                    </div>
                  </div>
                )}
                <div className="field-group">
                  <label htmlFor="move-reason" className="field-label">Motivo</label>
                  <input id="move-reason" type="text" className="input" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} required placeholder="Ej. Compra proveedor, merma, dispensado..." />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setMoveItem(null)} disabled={moving}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={moving}>{moving ? 'Registrando...' : 'Registrar movimiento'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {kardexItem && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && setKardexItem(null)}>
          <div className="modal" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <h3>Kardex auditable · {kardexItem.name}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setKardexItem(null)} aria-label="Cerrar Kardex">
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {loadingKardex ? (
                <div className="skeleton-box" />
              ) : movements.length === 0 ? (
                <p className="field-hint">Sin movimientos registrados para este artículo.</p>
              ) : (
                <div className="appointments-stack">
                  {movements.map((mov) => (
                    <div key={mov.id} className="pending-item">
                      <div className="pending-item-info">
                        <div className="appointment-top">
                          <span className={`badge ${mov.delta >= 0 ? 'badge-confirmada' : 'badge-cancelada'}`}>
                            {mov.delta >= 0 ? `+${mov.delta}` : mov.delta}
                          </span>
                          <strong>{MOVEMENT_LABELS[mov.type]}</strong>
                          <span className="field-hint tabular">
                            {mov.previousStock} → {mov.newStock}
                          </span>
                          {mov.reversedByMovementId && <span className="badge badge-reschedule">Anulado</span>}
                        </div>
                        <div className="field-hint">
                          {mov.reason}
                          {mov.patientName ? ` · Paciente: ${mov.patientName}` : ''}
                          {mov.batchNumber ? ` · Lote: ${mov.batchNumber}` : ''}
                        </div>
                        <div className="field-hint">
                          {mov.createdByName} · {new Date(mov.createdAt).toLocaleString('es-GT')}
                        </div>
                      </div>
                      {canAdjustOrReverse && mov.type !== 'anulacion' && !mov.reversedByMovementId && (
                        <div className="pending-item-actions">
                          <button
                            type="button"
                            className="btn btn-danger-soft btn-sm"
                            disabled={reversingId === mov.id}
                            onClick={() => {
                              setReverseTarget(mov);
                              setReverseReason('');
                            }}
                          >
                            <RotateCcw size={13} />
                            Anular
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setKardexItem(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {reverseTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reverse-mov-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !reversingId) setReverseTarget(null);
          }}
        >
          <div className="modal" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h3 id="reverse-mov-title">Anular movimiento de Kardex</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setReverseTarget(null)}
                disabled={Boolean(reversingId)}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={confirmReverse}>
              <div className="modal-body">
                <div className="booking-summary">
                  <strong>{reverseTarget.itemName}</strong> ·{' '}
                  {reverseTarget.delta > 0 ? `+${reverseTarget.delta}` : reverseTarget.delta}{' '}
                  ({MOVEMENT_LABELS[reverseTarget.type]})
                </div>
                <div className="field-group">
                  <label htmlFor="reverse-reason-input" className="field-label">
                    Motivo de la anulación
                  </label>
                  <input
                    id="reverse-reason-input"
                    type="text"
                    className="input"
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    placeholder="Ej. Error de cantidad al registrar dispensación"
                    minLength={3}
                    maxLength={240}
                    required
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setReverseTarget(null)}
                  disabled={Boolean(reversingId)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-danger-soft" disabled={Boolean(reversingId)}>
                  {reversingId ? 'Anulando...' : 'Confirmar anulación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
