import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule, NgIf, NgForOf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HistoricoService } from '../../services/historico-service';
import { firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { LoadingService } from '../../services/loading.service';
import { DataLoaderService } from '../../services/data-loader.service';

@Component({
  selector: 'app-historico',
  standalone: true,
  imports: [CommonModule, NgIf, NgForOf, FormsModule],
  templateUrl: './historico.html',
  styleUrls: ['./historico.css'],
})
export class HistoricoComponent implements OnInit {
  query = '';
  periodo = '';
  items: any[] = [];
  itemsAll: any[] = [];

  filtered: any[] = [];
  // import helpers (three types)
  importFile: File | null = null;

  importPeriodOptions: { value: string; label: string }[] = [];
  // pagination
  pageSize = 10;
  itemsPage = 1;
  periodOptions: { value: string; label: string }[] = [];

  // chart data
  pieData: { label: string; value: number }[] = [];
  barData: { label: string; value: number }[] = [];
  showCharts = false;

  loading = false;
  importTipo: any;
  importPeriodo: any;
  selectOpen = false;
  notice = ''; // small in-page notification message
  constructor(private svc: HistoricoService, private http: HttpClient, private loadingSvc: LoadingService, private dataLoader: DataLoaderService, private cdr: ChangeDetectorRef) { }

  ngOnInit(): void {
    this.initFromCacheOrFallback();
    this.generateImportPeriods(2020);
  }

  private async initFromCacheOrFallback() {
    try {
      // wait briefly for global DataLoader prefetch
      try { await this.dataLoader.waitForLoaded(3000); } catch (_) { /* timeout -> fallback */ }

      const cached = this.svc.getCachedList();
      if (cached) {
        try {
          const data = await firstValueFrom(cached);
          this.items = data || [];
          this.filtered = [...this.items];
          this.itemsPage = 1;
          this.buildPeriodOptions();
          try { this.cdr.detectChanges(); } catch (_) { }
          return;
        } catch (err) {
          console.warn('[Historico] error reading cached list, falling back', err);
        }
      }

      // fallback to original network fetch
      await this.loadAll();
    } catch (err) {
      console.error('[Historico] initFromCacheOrFallback error', err);
      await this.loadAll();
    }
  }

  /** Generate semester options from startYear (inclusive) up to current year/period.
   *  Period format: YYYY-1 and YYYY-2. The list will be sorted descending (most recent first).
   */
  generateImportPeriods(startYear = 2020) {
    const now = new Date();
    const currentYear = now.getFullYear();
    // assume period 1 = months Jan-Jun, period 2 = Jul-Dec
    const currentPeriod = now.getMonth() >= 6 ? 2 : 1;
    const opts: { value: string; label: string }[] = [];
    for (let y = startYear; y <= currentYear; y++) {
      opts.push({ value: `${y}-1`, label: `${y} - 1` });
      opts.push({ value: `${y}-2`, label: `${y} - 2` });
    }
    // trim future periods beyond current year/period
    const filtered = opts.filter(o => {
      const [yStr, pStr] = o.value.split('-');
      const y = Number(yStr);
      const p = Number(pStr);
      if (y > currentYear) return false;
      if (y === currentYear && p > currentPeriod) return false;
      return true;
    });
    // sort descending (latest first)
    filtered.sort((a, b) => (a.value < b.value ? 1 : -1));
    this.importPeriodOptions = filtered;
    // default to the most recent for each import section
    if (filtered.length) {
      this.importPeriodo = filtered[0].value;
    }
  }

  onImportFile(kind: String, ev: any) {
    console.log('onImportFile', kind, ev);
    const f = ev?.target?.files?.[0] || null;
    this.importFile = f;
  }



  cancelImport() {
    // Clear unified import fields
    this.importFile = null;
    this.importTipo = '';
    this.importPeriodo = '';
    this.selectOpen = false;
    // attempt to clear file input element value if present
    try {
      const sel = document.getElementById('importTipo') as HTMLSelectElement | null;
      if (sel) sel.value = '';
      const fileEl = document.getElementById('importFile') as HTMLInputElement | null;
      if (fileEl) {
        try {
          fileEl.value = '';
          // dispatch input/change so any listeners update
          fileEl.dispatchEvent(new Event('input'));
          fileEl.dispatchEvent(new Event('change'));
        } catch (e) {
          // fallback: try to replace the element (rare)
          console.warn('No se pudo limpiar input file por value, intentando reemplazar elemento', e);
          const parent = fileEl.parentElement;
          if (parent) {
            const clone = fileEl.cloneNode(true) as HTMLInputElement;
            clone.id = fileEl.id;
            parent.replaceChild(clone, fileEl);
          }
        }
      }
    } catch (e) {
      // ignore DOM clearing errors
    }

    // small notification
    this.notice = 'Importación cancelada';
    setTimeout(() => this.notice = '', 2500);
  }

  // parse CSV (basic) or XLSX via optional xlsx lib
  private async parseSpreadsheet(file: File): Promise<any[]> {
    const name = (file.name || '').toLowerCase();
    if (name.endsWith('.csv')) {
      const txt = await file.text();
      const lines = txt.split(/\r?\n/).filter(l => l.trim().length);
      if (!lines.length) return [];
      const headers = lines[0].split(',').map(h => h.trim());
      const rows = lines.slice(1).map(line => {
        // naive CSV split (doesn't handle quoted commas)
        const cols = line.split(',');
        const obj: any = {};
        headers.forEach((h, i) => obj[h.trim()] = (cols[i] || '').trim());
        return obj;
      });
      return rows;
    }

    // try xlsx
    try {
      const XLSX = await import('xlsx');
      const ab = await file.arrayBuffer();
      const wb = XLSX.read(ab, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json(ws, {
        header: 1,  // devuelve listas sin claves
        defval: ''
      });

      return json as any[];
    } catch (e) {
      console.error('No se pudo parsear xlsx:', e);
      return [];
    }
  }

  // process import: for each row, find existing by codigo_asignatura+periodo and create or update accordingly
  async processImportFile(kind: string) {
    let f: File | null = null;
    console.log(kind);
    console.log(this.importPeriodo);
    console.log(this.importTipo);
    let periodoSel = this.importPeriodo;
    f = this.importFile;
    console.log("periodoSel", periodoSel);
    console.log('Archivo seleccionado:', f);
    if (f == null) { alert('Selecciona un archivo primero'); return; }
    if (!periodoSel) { alert('Selecciona un periodo'); return; }

    if (kind === undefined || kind === null || kind === '') {
      alert('Selecciona un tipo de importación válido');
      return;
    }

    // Confirm with the user before proceeding
    try {
      const fileName = (f && (f as File).name) ? (f as File).name : '(sin nombre)';
      const tipoLabel = kind === 'aprobados' ? 'Aprobados' : kind === 'cancelaciones' ? 'Cancelaciones' : kind === 'reprobados' ? 'Reprobados' : String(kind);
      const confirmMsg = `¿Está seguro que desea importar el archivo "${fileName}", para el periodo ${periodoSel} y que los valores sean "${tipoLabel}"?`;
      if (!confirm(confirmMsg)) {
        console.log('Importación cancelada por el usuario');
        return;
      }
    } catch (e) {
      // if any issue with confirm, continue without blocking
      console.warn('No se pudo mostrar confirmación, continuando...', e);
    }

    let rows = await this.parseSpreadsheet(f);
    console.debug('Filas parseadas:', rows);
    if (!rows.length) { alert('No se encontraron filas en el archivo'); return; }


    const [anioStr, periodoStr] = (periodoSel || '').split('-');
    const anio = parseInt(anioStr, 10);
    const periodo = parseInt(periodoStr, 10);

    let processed = 0;
    let created = 0;
    let updated = 0;
    if (kind === "reprobados") {
      rows = rows.map(r => Array.isArray(r) ? r.slice(1) : r);
      console.log('Filas ajustadas para reprobados:', rows);
    }
    // Normalize rows to objects { codigo, total }
    const normalized: Array<{ codigo: string; total: number }> = [];
    if (kind != 'cancelaciones') {
      if (rows.length && Array.isArray(rows[0])) {
        for (const r of rows) {
          // skip empty/possible header rows
          if (!r || r.length === 0) continue;
          if (r[0] === '' || r[0] != 40 || (typeof r[0] === 'string' && r[0].toUpperCase().includes('CÓDIGO'))) continue;
          const codigo = (r[1] || '').toString().trim();
          const totalRaw = r[3];
          const total = Number(totalRaw || 0) || 0;
          if (!codigo) continue;
          normalized.push({ codigo, total });
        }
      } else {
        // rows are objects (CSV parsed into objects)
        for (const r of rows) {
          const codigo = (r['id_asignatura'] || r['codigo_asignatura'] || r['id'] || r['codigo'] || r['codigo_sede'] || r['CODIGO'] || r['codigo_sede'])?.toString?.()?.trim?.();
          const totalRaw = (r['total_reprobados'] || r['total_aprobados'] || r['total'] || r['Total_reprobados'] || r['TOTAL_REPROBADOS'] || r['total_reprobados']);
          const total = Number(totalRaw || 0) || 0;
          if (!codigo) continue;
          normalized.push({ codigo, total });
        }
      }
    }
    else{
      // cancelaciones: el layout esperado tiene columnas como [?, id_asignatura, ?, cancelados, ...]
      for (const r of rows) {
        if (!r || r.length === 0) continue;
        // validar la columna 1 (index 1) según petición
        const col1 = (r[1] || '').toString().trim();
        const col3 = (r[3] || '').toString().trim();

        if (col1 === '') continue;
        if (col3 === '') continue;
        if (col1.toLowerCase() === 'id asignatura') continue;
        if (col1.toLowerCase() === 'total general') continue;
        
        const codigo = col1;
        // tomar la columna 3 como cancelados; si está vacía => 0
        const raw = r[3];
        const total = Number(raw || 0) || 0;
        console.debug('[Historico][cancelaciones] row parsed (from for-loop):', { codigo, total });
        if (!codigo) continue;
        normalized.push({ codigo, total });
      }

    }

    if (normalized.length === 0) {
      alert('No se encontraron filas válidas para procesar');
      return;
    }

    // Build deduplicated query array for the server
    const queriesByCodigo = new Map<string, { codigo_asignatura: string; anio: number; periodo: number }>();
    for (const n of normalized) {
      const key = n.codigo.trim();
      if (!queriesByCodigo.has(key)) {
        queriesByCodigo.set(key, { codigo_asignatura: key, anio, periodo });
      }
    }
    const queries = Array.from(queriesByCodigo.values());

    // Single batch request to get existing rows
    let existingResp: any[] = [];
    try {
      const resp = await firstValueFrom(this.svc.getMatriculasHistoricasCAP(queries));
      existingResp = Array.isArray(resp) ? resp : (resp ? [resp] : []);
    } catch (e) {
      console.error('Error buscando existentes en lote', e);
      alert('Error buscando registros existentes en el servidor');
      return;
    }
    const existingByCodigo = new Map<string, any>();
    for (const ex of existingResp) {
      if (ex && ex.codigo_asignatura) existingByCodigo.set(String(ex.codigo_asignatura).trim(), ex);
    }
    // Collect create/update payloads using the batch lookup results
    const creates: any[] = [];
    const updates: any[] = [];
    for (const n of normalized) {
      const codigo_asignatura = n.codigo;
      const total = n.total;
      const match = existingByCodigo.get(String(codigo_asignatura).trim()) || null;
      if (match) {
        const upd: any = { id: match.id };
        if (kind === 'aprobados') upd.aprobados = total;
        if (kind === 'reprobados') upd.reprobados = total;
        if (kind === 'cancelaciones') upd.cancelaciones = total;
        updates.push(upd);
      } else {
        const payload: any = {
          codigo_asignatura: codigo_asignatura,
          anio: anio,
          periodo: periodo,
          matriculados: total,
          aprobados: kind === 'aprobados' ? total : 0,
          reprobados: kind === 'reprobados' ? total : 0,
          cancelaciones: kind === 'cancelaciones' ? total : 0,
        };
        creates.push(payload);
      }
    }

    // Execute batch updates and creates (if any)
    try {
      if (updates.length) {
        await firstValueFrom(this.svc.updateMatriculasHistoricasBatch(updates));
        updated += updates.length;
      }
    } catch (e) {
      console.error('Error ejecutando batch de updates', e);
      alert('Error al actualizar registros en el servidor');
    }

    try {
      if (creates.length) {
        console.log('Enviando batch de creaciones (chunked):', creates.length);
        const chunkSize = 500;
        const failedCreates: Array<{ index: number; error: any; chunkSize: number }> = [];
        for (let i = 0; i < creates.length; i += chunkSize) {
          const chunk = creates.slice(i, i + chunkSize);
          try {
            console.log(`Enviando chunk ${i}-${i + chunk.length - 1} (size=${chunk.length})`);
            await firstValueFrom(this.svc.createMatriculasHistoricasBatch(chunk));
            created += chunk.length;
          } catch (errChunk) {
            console.error(`Error en chunk de creacion starting at index ${i}`, errChunk);
            failedCreates.push({ index: i, error: errChunk, chunkSize: chunk.length });
            // continue with next chunk
          }
        }
        if (failedCreates.length) {
          console.warn('Algunos chunks fallaron al crear:', failedCreates.length, failedCreates);
          alert(`Algunas creaciones fallaron: ${failedCreates.length} chunks. Revisa la consola.`);
        } else {
          console.log('Todos los chunks de creacion completaron correctamente');
        }
      }
    } catch (e) {
      console.error('Error ejecutando batch de creates', e);
      alert('Error al crear registros en el servidor');
    }

    processed = created + updated;

    alert(`Procesado: ${processed}. Creados: ${created}. Actualizados: ${updated}`);
    // refresh data
    this.loadAll();
  }

  async loadAll() {
    console.log('[Historico] Fetching historico...');
    try {
      this.loading = true;
      if (this.loadingSvc) this.loadingSvc.show();
      const data = await firstValueFrom(this.svc.list());
      this.items = data || [];
      this.filtered = [...this.items];
      this.itemsPage = 1;


    } catch (e) {
      console.error('Error cargando historico', e);
      alert('Error cargando datos históricos');
    } finally {
      this.loading = false;
      if (this.loadingSvc) this.loadingSvc.hide();
      this.buildPeriodOptions();

    }
  }

  buildPeriodOptions() {
    console.log('Period options built:', this.periodOptions);

    const set = new Map<string, string>();
    for (const r of this.items) {
      const key = `${r.anio}-${r.periodo}`;
      const label = `${r.anio} - ${r.periodo}`;
      if (!set.has(key)) set.set(key, label);
    }
    this.periodOptions = Array.from(set.entries()).map(([value, label]) => ({ value, label }));
    console.log('Period options built:', this.periodOptions);
    this.importPeriodo = '';

  }

  onSearch() {
    const q = this.query.trim().toLowerCase();
    const p = this.periodo.trim();
    this.filtered = this.items.filter(it => {
      const matchPeriod = !p || `${it.anio}-${it.periodo}` === p || it.periodo === p || String(it.anio) === p;
      const matchQuery = !q || ((it.codigo_asignatura || '') + ' ' + (it.nombre_asignatura || '')).toLowerCase().includes(q);
      return matchPeriod && matchQuery;
    });

    // reset pagination and build charts from filtered data
    this.itemsPage = 1;
    if (this.filtered.length) {
      this.buildCharts();
      this.showCharts = true;
    } else {
      this.showCharts = false;
      this.pieData = [];
      this.barData = [];
    }
  }

  clear() {
    this.query = '';
    this.periodo = '';
    this.filtered = [...this.items];
    this.itemsPage = 1;
    this.showCharts = false;
    this.pieData = [];
    this.barData = [];
  }

  // --- pagination helpers for historico table ---
  get totalItemsPages(): number {
    const total = Math.max(1, Math.ceil((this.filtered?.length || 0) / this.pageSize));
    return total;
  }

  get pagedFiltered() {
    const start = (this.itemsPage - 1) * this.pageSize;
    const end = start + this.pageSize;
    return (this.filtered || []).slice(start, end);
  }

  setItemsPage(n: number) {
    if (!n || n < 1) n = 1;
    if (n > this.totalItemsPages) n = this.totalItemsPages;
    this.itemsPage = n;
  }

  get itemsPageNumbers(): Array<number | string> {
    return this.getPageButtons(this.totalItemsPages, this.itemsPage);
  }

  /**
   * Helper used to generate truncated page button tokens like [1,2,3,'...',10]
   */
  getPageButtons(total: number, current: number): Array<number | string> {
    const out: Array<number | string> = [];
    if (!total || total < 2) return total === 1 ? [1] : [];
    if (total <= 7) {
      for (let i = 1; i <= total; i++) out.push(i);
      return out;
    }
    if (current <= 4) {
      for (let i = 1; i <= 5; i++) out.push(i);
      out.push('...');
      out.push(total);
      return out;
    }
    if (current >= total - 3) {
      out.push(1);
      out.push('...');
      for (let i = total - 4; i <= total; i++) out.push(i);
      return out;
    }
    out.push(1);
    out.push('...');
    out.push(current - 1);
    out.push(current);
    out.push(current + 1);
    out.push('...');
    out.push(total);
    return out;
  }

  buildCharts() {
    const totalMatriculados = this.filtered.reduce((s, r) => s + Number(r.matriculados || 0), 0);
    const aprobados = this.filtered.reduce((s, r) => s + Number(r.aprobados || 0), 0);
    const reprobados = this.filtered.reduce((s, r) => s + Number(r.reprobados || 0), 0);
    const cancelaciones = this.filtered.reduce((s, r) => s + Number(r.cancelaciones || 0), 0);

    this.pieData = [
      { label: 'Aprobados', value: aprobados },
      { label: 'Reprobados', value: reprobados },
      { label: 'Cancelaciones', value: cancelaciones },
    ];

    // barData for estudiantes especiales, transferencias, reingresos, atrasados (assuming fields exist)
    const transferInterna = this.filtered.reduce((s, r) => s + Number(r.transferencia_interna || 0), 0);
    const transferExterna = this.filtered.reduce((s, r) => s + Number(r.transferencia_externa || 0), 0);
    const reingresos = this.filtered.reduce((s, r) => s + Number(r.reingresos || 0), 0);
    const especiales = this.filtered.reduce((s, r) => s + Number(r.estudiantes_especiales || 0), 0);
    const atrasados = this.filtered.reduce((s, r) => s + Number(r.atrasados || 0), 0);

    this.barData = [
      { label: 'Transferencias internas', value: transferInterna },
      { label: 'Transferencias externas', value: transferExterna },
      { label: 'Reingresos', value: reingresos },
      { label: 'Estudiantes especiales', value: especiales },
      { label: 'Atrasados', value: atrasados },
    ];
  }

  // helper for pie colors
  pieColor(i: number) {
    const palette = ['#4caf50', '#f44336', '#ff9800', '#2196f3', '#9c27b0'];
    return palette[i % palette.length];
  }

  // compute SVG arc path for pie slice index
  calcArcPath(index: number) {
    const total = this.pieData.reduce((s, p) => s + (p.value || 0), 0);
    if (!total) return '';
    const startAngle = this.pieData.slice(0, index).reduce((s, p) => s + (p.value || 0) / total * Math.PI * 2, 0);
    const slice = this.pieData[index];
    const angle = (slice.value || 0) / total * Math.PI * 2;
    const endAngle = startAngle + angle;
    const r = 90;
    const large = angle > Math.PI ? 1 : 0;
    const start = { x: Math.cos(startAngle - Math.PI / 2) * r, y: Math.sin(startAngle - Math.PI / 2) * r };
    const end = { x: Math.cos(endAngle - Math.PI / 2) * r, y: Math.sin(endAngle - Math.PI / 2) * r };
    const d = `M 0 0 L ${start.x} ${start.y} A ${r} ${r} 0 ${large} 1 ${end.x} ${end.y} Z`;
    return d;
  }

  // position for pie label (percentage) at slice centroid
  calcArcLabelPos(index: number) {
    const total = this.pieData.reduce((s, p) => s + (p.value || 0), 0);
    if (!total) return { x: 0, y: 0, pct: 0 };
    const startAngle = this.pieData.slice(0, index).reduce((s, p) => s + (p.value || 0) / total * Math.PI * 2, 0);
    const slice = this.pieData[index];
    const angle = (slice.value || 0) / total * Math.PI * 2;
    const mid = startAngle + angle / 2;
    const r = 90 * 0.6;
    const x = Math.cos(mid - Math.PI / 2) * r;
    const y = Math.sin(mid - Math.PI / 2) * r;
    const pct = total ? Math.round(((slice.value || 0) / total) * 100) : 0;
    return { x, y, pct };
  }

  percentFor(index: number) {
    const total = this.pieData.reduce((s, p) => s + (p.value || 0), 0);
    if (!total) return '0%';
    const v = this.pieData[index]?.value || 0;
    return Math.round((v / total) * 100) + '%';
  }

  // bar chart helpers
  maxBarValue() {
    return Math.max(1, ...this.barData.map(b => b.value || 0));
  }

  calcBarH(value: number) {
    const max = this.maxBarValue();
    const h = Math.round((value / max) * 200);
    return h;
  }

  calcBarY(value: number) {
    const h = this.calcBarH(value);
    return 200 - h;
  }

  barColor(i: number) {
    const palette = ['#3f51b5', '#009688', '#ff5722', '#8bc34a', '#607d8b'];
    return palette[i % palette.length];
  }
}
