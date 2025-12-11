import { Component, OnInit, ChangeDetectorRef, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EstimacionService } from '../../services/estimacion-service';
import { HistoricoService } from '../../services/historico-service';
import { AsignaturasService } from '../../services/asignaturas-service';
import { AulasService } from '../../services/aulas-service';
import { DataLoaderService } from '../../services/data-loader.service';
import { Asignatura } from '../../models/asignatura';
import { Aula } from '../../models/aula';
import { MatriculaHistorica } from '../../models/matricula-historica';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-estimacion',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './estimacion.html',
  styleUrls: ['./estimacion.css'],
})
export class EstimacionComponent implements OnInit {
  periodos: string[] = [];
  periodoSeleccionado = '';
  asignaturas: Asignatura[] = [];
  asignaturaSeleccionada: Asignatura | null = null;
  // search/filter for asignaturas select
  asignaturaFilter: string = '';

  // general form
  anioAcademico: number | null = null;
  periodo: string = '';

  // estimation mode: 'single' or 'all'
  estimateMode: 'single' | 'all' | null = null;

  // single-asignatura inputs
  inscritosPrev: number | null = null;
  tasaCrecimiento: number | null = null; // %
  tasaDesercion: number | null = null; // %
  reprobados: number | null = null;
  // tasa de reprobación promedio (porcentaje)
  tasaReprobacion: number | null = null;

  // bulk table rows (when estimating for all) - left empty for real data
  bulkRows: Array<any> = [];

  capacidadAula = 0;
  // whether the inscritosPrev input is editable by user (enabled when no historico available)
  inscritosEditable: boolean = false;

  // results
  sugerido: number | null = null;
  finalAsignado: number | null = null;
  estimatedResults: Array<any> = [];
  // filas agregadas por el usuario (cola/tabla inferior)
  addedEstimations: Array<any> = [];

  // aulas catalog (predefinido) as model instances
  aulas: Aula[] = [];

  historicoData: any[] = [];
  // historico mapeado a instancias de MatriculaHistorica
  historicoRecords: MatriculaHistorica[] = [];
  // mapa codigo -> registros ordenados por anio/periodo desc (más reciente primero)
  historicoMap: Record<string, MatriculaHistorica[]> = {};
  // periodo adicional calculado a partir del historico (por ejemplo: si ultimo es 2025-2 -> 2026-1)
  private _nextHistoricoPeriod: string | null = null;

  estimaciones: any[] = [];

  // pagination for saved estimaciones table
  pageSize = 10;
  estimacionesPage = 1;

  loading = false;
  showResults = false;

  constructor(
    private estimSrv: EstimacionService,
    private histSrv: HistoricoService,
    private asigSrv: AsignaturasService,
    private aulasSrv: AulasService,
    private cd: ChangeDetectorRef,
    private ngZone: NgZone,
    private dataLoader: DataLoaderService
  ) { }

  // Toggle estimate mode: if already active, deactivate and hide module
  toggleMode(mode: 'single' | 'all') {
    if (this.estimateMode === mode) {
      this.estimateMode = null;
      // hide results and reset form when closing the module; ensure run inside NgZone
      try {
        this.ngZone.run(() => {
          this.resetForm();
          this.cd.detectChanges();
        });
      } catch (e) {
        try { this.cd.detectChanges(); } catch (e) { /* noop */ }
      }
    } else {
      this.estimateMode = mode;
      try {
        this.ngZone.run(() => this.cd.detectChanges());
      } catch (e) {
        try { this.cd.detectChanges(); } catch (e) { /* noop */ }
      }
    }
  }

  // Reset the estimation form fields and hide results
  resetForm() {
    console.log('[Estimacion] resetForm called');
    // keep periodoSeleccionado (auto-selected) intact
    this.asignaturaSeleccionada = null;
    this.asignaturaFilter = '';
    this.inscritosPrev = null;
    this.inscritosEditable = false;
    this.tasaCrecimiento = null;
    this.tasaDesercion = null;
    this.reprobados = null;
    this.tasaReprobacion = null;
    this.capacidadAula = 0;
    this.sugerido = null;
    this.finalAsignado = null;
    this.estimatedResults = [];
    // keep bulkRows/addedEstimations as the user may want them preserved
    this.showResults = false;
    // force change detection so the UI reflects the cleared state immediately
    try { this.cd.detectChanges(); } catch (e) { /* noop */ }
  }

  // Clear the selected asignatura and reset related input fields to defaults
  clearSelection() {
    try {
      this.ngZone.run(() => {
        this.asignaturaSeleccionada = null;
        this.asignaturaFilter = '';
        // reset numeric inputs to defaults
        this.inscritosPrev = null;
        this.tasaCrecimiento = null;
        this.tasaDesercion = null;
        this.tasaReprobacion = null;
        this.reprobados = null;
        this.inscritosEditable = false;
        this.estimatedResults = [];
        this.showResults = false;
        try { this.cd.detectChanges(); } catch (e) { /* noop */ }
      });
    } catch (e) {
      this.asignaturaSeleccionada = null;
      this.asignaturaFilter = '';
      this.inscritosPrev = null;
      this.tasaCrecimiento = null;
      this.tasaDesercion = null;
      this.tasaReprobacion = null;
      this.reprobados = null;
      this.inscritosEditable = false;
      this.estimatedResults = [];
      this.showResults = false;
    }
  }

  ngOnInit(): void {
    // Ensure period selection is computed immediately on module init (always run)
    // This is separated from loadInitials so the period logic executes even
    // if the cached data is not yet available.
    try { this.buildPeriodSelection(); } catch (e) { /* noop */ }

    // Data should be prefetched by DataLoaderService at dashboard load.
    // Try to populate from cached Observables to avoid triggering concurrent fetches.
    this.initFromCacheOrFallback();
  }

  private async initFromCacheOrFallback() {
    try {
      // wait briefly for DataLoader to complete prefetch (avoid immediate fallbacks)
      try { await this.dataLoader.waitForLoaded(3000); } catch (e) { /* ignore timeout */ }
      const asigObs = this.asigSrv.getCachedList();
      const histObs = this.histSrv.getCachedList();
      const aulasObs = this.aulasSrv.getCachedList();
      const estimObs = this.estimSrv.getCachedList();
      console.log('[Estimacion] initFromCacheOrFallback cache observables:', { asigObs, histObs, aulasObs, estimObs });
      if (asigObs && histObs && aulasObs) {
        // all cached: read them without initiating new HTTP requests
        const [asigs, hist, aulas] = await Promise.all([
          firstValueFrom(asigObs),
          firstValueFrom(histObs),
          firstValueFrom(aulasObs)
        ]);
        this.asignaturas = (asigs || []).map((a: any) => Asignatura.fromDto(a));
        this.historicoData = hist || [];
        try { this.aulas = (aulas || []).map((x: any) => Aula.fromDto(x)); } catch (e) { this.aulas = []; }
        this.historicoRecords = (this.historicoData || []).map((h: any) => MatriculaHistorica.fromDto(h));
        this.buildHistoricoMap();
        // update period selection now that historico map is built
        try { this.buildPeriodSelection(); } catch (e) { console.warn('[Estimacion] buildPeriodSelection failed', e); }
      } else {
        // fallback: use existing loadInitials which may issue requests if cache not present
        console.warn('[Estimacion] cache not complete, falling back to loadInitials (may trigger network requests)');
        await this.loadInitials();
      }

      if (estimObs) {
        this.estimaciones = await firstValueFrom(estimObs);
      } else {
        await this.loadEstimaciones();
      }

    } catch (e) {
      console.error('[Estimacion] initFromCacheOrFallback error', e);
      // ensure minimal initialization so component still works
      try { await this.loadInitials(); } catch (e2) { /* ignore */ }
      try { await this.loadEstimaciones(); } catch (e3) { /* ignore */ }
    }
  }

  // devuelve la lista filtrada por codigo o nombre (case-insensitive)
  get filteredAsignaturas(): Asignatura[] {
    const q = (this.asignaturaFilter || '').trim().toLowerCase();
    if (!q) return this.asignaturas;
    return this.asignaturas.filter(a => {
      const name = (a.getDisplayName() || '').toLowerCase();
      const code = (a.codigo || a.codigo_asignatura || '').toLowerCase();
      return name.includes(q) || code.includes(q);
    });
  }

  async loadInitials() {
    // load asignaturas and historico to build period list
    try {
      this.loading = true;
      const [asigs, hist, aulas] = await Promise.all([
        firstValueFrom(this.asigSrv.list()),
        firstValueFrom(this.histSrv.list()),
        firstValueFrom(this.aulasSrv.list())
      ]);
      this.asignaturas = (asigs || []).map((a: any) => Asignatura.fromDto(a));
      this.historicoData = hist || [];
      // cargar aulas desde el servicio y mapear a modelo Aula
      try {
        this.aulas = (aulas || []).map((x: any) => Aula.fromDto(x));
      } catch (e) {
        console.warn('[Estimacion] no se pudieron mapear aulas, usando array vacío', e);
        this.aulas = [];
      }
      // map historico rows to MatriculaHistorica
      this.historicoRecords = (this.historicoData || []).map((h: any) => MatriculaHistorica.fromDto(h));
      this.buildHistoricoMap();
      // build and select the period (moved to its own method so it runs on module init)
      try { this.buildPeriodSelection(); } catch (e) { console.warn('[Estimacion] buildPeriodSelection failed', e); }
    } catch (e) {
      console.error('[Estimacion] Error loading initials', e);
    } finally {
      this.loading = false;
    }
  }

  buildHistoricoMap() {
    this.historicoMap = {};
    for (const r of this.historicoRecords) {
      const raw = (r.codigo_asignatura || '').toString();
      const key = this.normalizeCode(raw);
      if (!key) continue;
      if (!this.historicoMap[key]) this.historicoMap[key] = [];
      this.historicoMap[key].push(r);
    }
    // ordenar por anio/periodo descendente para tener el registro más reciente primero
    for (const k of Object.keys(this.historicoMap)) {
      this.historicoMap[k].sort((a, b) => {
        const ay = Number(a.anio || 0), by = Number(b.anio || 0);
        if (ay !== by) return by - ay;
        const ap = String(a.periodo || ''), bp = String(b.periodo || '');
        return bp.localeCompare(ap);
      });
    }

    // Calcular periodo siguiente al más reciente en el histórico global.
    // Buscamos el registro más reciente (mayor año, y en caso de empate mayor periodo).
    let maxAnio = Number.NEGATIVE_INFINITY;
    let maxPeriodo: string | null = null;
    for (const r of this.historicoRecords) {
      const ay = Number(r.anio || 0);
      const per = r.periodo != null ? String(r.periodo) : '';
      if (ay > maxAnio) {
        maxAnio = ay;
        maxPeriodo = per;
      } else if (ay === maxAnio) {
        // intentar comparar periodos numéricamente si es posible
        const pnum = Number(maxPeriodo || '0');
        const rnum = Number(per || '0');
        if (!isNaN(pnum) && !isNaN(rnum)) {
          if (rnum > pnum) maxPeriodo = per;
        } else {
          // fallback: comparar por string
          if ((per || '') > (maxPeriodo || '')) maxPeriodo = per;
        }
      }
    }

    if (maxAnio !== Number.NEGATIVE_INFINITY && maxPeriodo != null) {
      // Si el periodo es numérico, asumimos semestres 1/2 y avanzamos en consecuencia.
      const perNum = Number(maxPeriodo);
      if (!isNaN(perNum)) {
        if (perNum >= 2) {
          // por ejemplo 2025-2 -> siguiente 2026-1
          this._nextHistoricoPeriod = `${maxAnio + 1}-1`;
        } else {
          // por ejemplo 2025-1 -> siguiente 2025-2
          this._nextHistoricoPeriod = `${maxAnio}-${perNum + 1}`;
        }
      } else {
        // si no es numérico, fallback: avanzar año conservando el mismo periodo string
        this._nextHistoricoPeriod = `${maxAnio + 1}-${maxPeriodo}`;
      }
    } else {
      this._nextHistoricoPeriod = null;
    }
  }

  /**
   * Construye la lista interna de `periodos` y selecciona `periodoSeleccionado`.
   * Esta operación está separada para poder ejecutarla siempre al iniciar el módulo
   * sin depender de que `loadInitials()` se haya ejecutado.
   */
  buildPeriodSelection() {
    try {
      const set = new Set<string>();
      for (const r of this.historicoData || []) {
        if (r && (r.anio != null) && (r.periodo != null)) set.add(`${r.anio}-${r.periodo}`);
      }
      if (this._nextHistoricoPeriod) set.add(this._nextHistoricoPeriod);
      const allPeriods = Array.from(set).sort();

      // Decide default period: prefer the computed next historic period. If not present,
      // derive the "next period" from today's date (semestres: 1 => 2, 2 => next year 1).
      let defaultPeriod: string | null = this._nextHistoricoPeriod || null;
      if (!defaultPeriod) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1; // 1..12
        const currentPeriod = month <= 6 ? 1 : 2;
        if (currentPeriod === 1) {
          defaultPeriod = `${year}-2`;
        } else {
          defaultPeriod = `${year + 1}-1`;
        }
      }

      if (defaultPeriod) {
        // advance the computed default by one period (semester)
        const parts = String(defaultPeriod).split('-');
        const y = Number(parts[0]);
        const p = Number(parts[1]);
        let finalPeriod = defaultPeriod;
        if (!isNaN(y) && !isNaN(p)) {
          let nextY = y;
          let nextP = p + 1;
          if (nextP > 2) { nextP = 1; nextY = y + 1; }
          finalPeriod = `${nextY}-${nextP}`;
        } else {
          if (!isNaN(Number(parts[0]))) {
            finalPeriod = `${Number(parts[0]) + 1}-${parts[1] || '1'}`;
          }
        }
        this.periodos = [finalPeriod];
        this.periodoSeleccionado = finalPeriod;
      } else {
        this.periodos = allPeriods;
      }
    } catch (e) {
      console.warn('[Estimacion] buildPeriodSelection error', e);
      // fallback: set periodoSeleccionado from today's date
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const currentPeriod = month <= 6 ? 1 : 2;
      if (currentPeriod === 1) this.periodoSeleccionado = `${year}-2`; else this.periodoSeleccionado = `${year + 1}-1`;
      this.periodos = [this.periodoSeleccionado];
    }
  }

  // normaliza un código para comparación: trim + uppercase
  normalizeCode(raw: string) {
    return (raw || '').toString().trim().toUpperCase();
  }

  // Devuelve los registros históricos para un código que sean anteriores
  // al periodoSeleccionado (si se pasa). Ordenados por año/periodo descendente (más reciente primero).
  getHistoricoBefore(code: string, periodoSeleccionado?: string): MatriculaHistorica[] {
    const key = this.normalizeCode(code || '');
    const rows: MatriculaHistorica[] = (this.historicoMap[key] || []).slice();
    if (!periodoSeleccionado || periodoSeleccionado.toString().trim() === '') {
      return rows;
    }
    // parse selected
    const [selAnioStr, selPerStr] = String(periodoSeleccionado).split('-');
    const selAnio = Number(selAnioStr || NaN);
    const selPerNum = Number(selPerStr);
    return rows.filter(r => {
      const ry = Number(r.anio || 0);
      const rper = String(r.periodo || '');
      const rperNum = Number(rper);
      if (!isNaN(selAnio) && ry < selAnio) return true;
      if (!isNaN(selAnio) && ry > selAnio) return false;
      // same year -> compare period (try numeric first)
      if (!isNaN(selPerNum) && !isNaN(rperNum)) return rperNum < selPerNum;
      // fallback to string comparison
      return String(rper) < String(selPerStr);
    }).sort((a, b) => {
      // ordenar descendente: mayor anio/periodo primero
      const ay = Number(a.anio || 0), by = Number(b.anio || 0);
      if (ay !== by) return by - ay;
      const ap = String(a.periodo || ''), bp = String(b.periodo || '');
      return bp.localeCompare(ap);
    });
  }

  // Agrega métricas agregadas a partir de los registros históricos de una asignatura.
  // Si se pasa `periodoSeleccionado`, solo se consideran los registros anteriores a ese periodo.
  // Devuelve { avgInscritos, avgCrecimientoPct, avgDesercionPct, avgReprobados }
  aggregateHistorico(code: string, periodoSeleccionado?: string) {
    const key = this.normalizeCode(code || '');
    const rows = this.getHistoricoBefore(code, periodoSeleccionado) || [];
    if (!rows || rows.length === 0) return null;
    // avg inscritos
    const totalInscritos = rows.reduce((s, r) => s + (Number(r.matriculados || 0)), 0);
    const avgInscritos = totalInscritos / rows.length;
    // crecimiento: calcular porcentajes entre pares consecutivos (recent -> prev) y promediar
    const crecimientos: number[] = [];
    for (let i = 0; i < rows.length - 1; i++) {
      const cur = rows[i];
      const prev = rows[i + 1];
      if (prev.matriculados && Number(prev.matriculados) > 0 && cur.matriculados != null) {
        const pct = ((Number(cur.matriculados) - Number(prev.matriculados)) / Number(prev.matriculados)) * 100;
        crecimientos.push(pct);
      }
    }
    const avgCrecimientoPct = crecimientos.length ? (crecimientos.reduce((s, v) => s + v, 0) / crecimientos.length) : 0;
    // desercion: usar suma(cancelaciones) / suma(matriculados) * 100 si hay cancelaciones
    const totalCancel = rows.reduce((s, r) => s + (Number(r.cancelaciones || 0)), 0);
    const totalMat = rows.reduce((s, r) => s + (Number(r.matriculados || 0)), 0);
    const avgDesercionPct = totalMat > 0 ? (totalCancel / totalMat) * 100 : 0;
    // reprobados: promedio simple por registro (fallback a repitentes si no hay reprobados)
    const totalReprobados = rows.reduce((s, r) => s + (Number(r.reprobados != null ? r.reprobados : (r.repitentes != null ? r.repitentes : 0))), 0);
    const avgReprobados = rows.length ? Math.round(totalReprobados / rows.length) : 0;
    // reingresos / transferencias: promedios simples por registro (si existen campos en el histórico)
    const totalReingresos = rows.reduce((s, r) => s + (Number(r['reingresos'] || 0)), 0);
    const avgReingresos = rows.length ? Math.round(totalReingresos / rows.length) : 0;
    const totalTransfInt = rows.reduce((s, r) => s + (Number(r['transferencia_interna'] || 0)), 0);
    const avgTransfInt = rows.length ? Math.round(totalTransfInt / rows.length) : 0;
    const totalTransfExt = rows.reduce((s, r) => s + (Number(r['transferencia_externa'] || 0)), 0);
    const avgTransfExt = rows.length ? Math.round(totalTransfExt / rows.length) : 0;
    return { avgInscritos, avgCrecimientoPct, avgDesercionPct, avgReprobados, avgReingresos, avgTransfInt, avgTransfExt };
  }

  async estimar() {
    // compute estimation depending on mode
    if (!this.estimateMode) { alert('Seleccione modo de estimación (por asignatura o para todas)'); return; }

    if (this.estimateMode === 'single') {
      if (!this.asignaturaSeleccionada) { alert('Seleccione una asignatura'); return; }
      // usar agregados de todo el histórico para los cálculos
      const code = this.asignaturaSeleccionada.codigo || this.asignaturaSeleccionada.codigo_asignatura || '';
      const agg = this.aggregateHistorico(code, this.periodoSeleccionado);
      if (agg) {
        // inscritosPrev debe ser la última cantidad registrada (most recent)
        const recent = this.getHistoricoBefore(code, this.periodoSeleccionado)[0];
        if (recent && recent.matriculados != null) {
          this.inscritosPrev = Number(recent.matriculados);
          // si hay registro reciente podemos calcular tasa de reprobación puntual
          if (recent.reprobados != null && Number(recent.matriculados) > 0) {
            this.tasaReprobacion = Math.round((Number(recent.reprobados) / Number(recent.matriculados)) * 100 * 100) / 100;
          }
        } else {
          this.inscritosPrev = Math.round(agg.avgInscritos);
          // tasa promedio a partir de promedios: avgReprobados / avgInscritos
          if (agg.avgInscritos && agg.avgInscritos > 0) {
            this.tasaReprobacion = Math.round((agg.avgReprobados / agg.avgInscritos) * 100 * 100) / 100;
          } else {
            this.tasaReprobacion = 0;
          }
        }
        this.tasaCrecimiento = Math.round(agg.avgCrecimientoPct * 100) / 100;
        this.tasaDesercion = Math.round(agg.avgDesercionPct * 100) / 100;
        this.reprobados = Math.round(agg.avgReprobados);
      } else {
        console.debug('[Estimacion] estimar - no hay historico agregado para', code);
      }
      if (this.inscritosPrev == null) { alert('Ingrese el número de inscritos previos para la asignatura'); return; }
      // normalize inputs
      const inscritos = Number(this.inscritosPrev || 0);
      const crecimiento = Number(this.tasaCrecimiento || 0);
      const desercion = Number(this.tasaDesercion || 0);
      const rep = Number(this.reprobados || 0);
      // Mostrar estadísticas de histórico si están disponibles
      if (agg) {
      }
      // Detallar pasos del cálculo de proyección
      const paso1 = inscritos;
      const paso2 = paso1 + (paso1 * (crecimiento / 100)); // aplicar crecimiento
      const paso3 = paso2 - (paso2 * (desercion / 100)); // aplicar deserción
      const paso4 = paso3 + rep; // sumar reprobados/repeaters
      // compute cupos según fórmula requerida
      const cupos = this.computeCupos(inscritos, crecimiento, desercion, rep);
      // recomendación de aula
      const rec = this.recomendarAula(code,cupos);
      this.sugerido = cupos;
      this.finalAsignado = rec.requiereDivision ? null : (this.capacidadAula && this.capacidadAula > 0 ? Math.min(this.capacidadAula, cupos) : cupos);
      const singleResults = [{ asignatura: this.asignaturaSeleccionada.nombre || this.asignaturaSeleccionada.codigo, cupos, aula: rec.aula, capacidad: rec.capacidad, grupos: rec.grupos, requiereDivision: rec.requiereDivision, mensaje: rec.mensaje }];
      try {
        this.ngZone.run(() => {
          this.estimatedResults = singleResults;
          this.showResults = true;
          try { this.cd.detectChanges(); } catch (e) { /* noop */ }
        });
      } catch (e) {
        this.estimatedResults = singleResults;
        this.showResults = true;
      }
      // attach codigo_asignatura for reliable saving
      if (this.estimatedResults && this.estimatedResults[0]) {
        this.estimatedResults[0].codigo_asignatura = this.asignaturaSeleccionada.codigo || this.asignaturaSeleccionada.codigo_asignatura || null;
        this.estimatedResults[0].nombre_asignatura = this.asignaturaSeleccionada.nombre || this.asignaturaSeleccionada.getDisplayName() || null;
      }
      this.showResults = true;
      return;
    }

    if (this.estimateMode === 'all') {
      // Para el modo 'all' recorremos el catálogo de asignaturas (o las filas de bulkRows
      // si el usuario añadió manualmente filas) y aplicamos la misma lógica que en 'single'
      // pero usando los agregados históricos anteriores al periodo seleccionado.
      if (!this.periodoSeleccionado || (typeof this.periodoSeleccionado === 'string' && this.periodoSeleccionado.trim() === '')) {
        alert('Seleccione un periodo antes de calcular la estimación.');
        return;
      }

      const results: any[] = [];
      const source = (this.bulkRows && this.bulkRows.length > 0) ? this.bulkRows : this.asignaturas;

      // Ensure we have the persisted estimaciones loaded so we can skip already-saved items
      try {
        if (!this.estimaciones || this.estimaciones.length === 0) await this.loadEstimaciones();
      } catch (e) { console.warn('[Estimacion] no se pudieron cargar estimaciones para verificación de duplicados', e); }

      // Build a quick lookup set for existing saved estimaciones by key: NORMALIZED_CODE|ANIO|PERIODO
      const existingKeys = new Set<string>();
      try {
        const [anioSelStr, periodoSelStr] = ('' + (this.periodoSeleccionado || '')).split('-');
        const anioSelNum = Number(anioSelStr || NaN);
        const periodoSel = (periodoSelStr || '').toString();
        for (const e of (this.estimaciones || [])) {
          const code = this.normalizeCode((e.codigo_asignatura || e.codigo || '') + '');
          const ay = Number(e.anio != null ? e.anio : (anioSelNum || NaN));
          const per = (e.periodo != null ? String(e.periodo) : periodoSel);
          if (code && !isNaN(ay) && per != null) existingKeys.add(`${code}|${ay}|${per}`);
        }
      } catch (err) { console.warn('[Estimacion] error construyendo lookup de estimaciones existentes', err); }

      for (const item of source) {
        // determinar código y nombre según el tipo de item (Asignatura o fila libre)
        let code = '';
        let displayName = '';
        try {
          if (item && (item.codigo || item.codigo_asignatura)) {
            code = item.codigo || item.codigo_asignatura || '';
            displayName = item.nombre || (item.getDisplayName && item.getDisplayName && item.getDisplayName()) || (item.asignatura || code);
          } else if (typeof item === 'string') {
            code = item;
            displayName = item;
          } else {
            // fallback: intentar mapear campos comunes
            code = item && (item.codigo_asignatura || item.codigo) ? (item.codigo_asignatura || item.codigo) : '';
            displayName = item && (item.asignatura || item.nombre) ? (item.asignatura || item.nombre) : code;
          }
        } catch (e) {
          code = '';
          displayName = '';
        }

        const normalized = this.normalizeCode(String(code || ''));
        if (!normalized) {
          // no hay código válido, saltar
          continue;
        }

        // If an estimation for this codigo+anio+periodo already exists in DB, skip it
        try {
          const [selAnioStr, selPerStr] = ('' + (this.periodoSeleccionado || '')).split('-');
          const selAnioNum = Number(selAnioStr || NaN);
          const selPer = (selPerStr || '').toString();
          const key = `${normalized}|${selAnioNum}|${selPer}`;
          if (existingKeys.has(key)) {
            // skip calculation and don't include in results
            continue;
          }
        } catch (err) {
          // on any error, proceed with calculation (fail-open)
          console.warn('[Estimacion] error checking existing estimation for', normalized, err);
        }

        const agg = this.aggregateHistorico(code, this.periodoSeleccionado);
        if (!agg) {
          console.debug('[Estimacion] all - sin historico agregado para', code);
          continue;
        }

        // Para el modo 'all' usamos el promedio de inscritos anteriores como base
        const inscritos = Math.round(agg.avgInscritos || 0);
        const crecimiento = Math.round((agg.avgCrecimientoPct || 0) * 100) / 100;
        const desercion = Math.round((agg.avgDesercionPct || 0) * 100) / 100;
        const rep = Math.round(agg.avgReprobados || 0);
        const tasaRep = (agg.avgInscritos && agg.avgInscritos > 0) ? Math.round((agg.avgReprobados / agg.avgInscritos) * 100 * 100) / 100 : 0;

        // Detallar pasos (igual que en single)
        const paso1 = inscritos;
        const paso2 = paso1 + (paso1 * (crecimiento / 100));
        const paso3 = paso2 - (paso2 * (desercion / 100));
        const paso4 = paso3 + rep;

        const cupos = this.computeCupos(inscritos, crecimiento, desercion, rep);
        const rec = this.recomendarAula(code, cupos);

        results.push({
          codigo_asignatura: code,
          nombre_asignatura: displayName || this.getAsignaturaNombre(code) || code,
          cupos,
          aula: rec.aula,
          capacidad: rec.capacidad,
          grupos: rec.grupos,
          requiereDivision: rec.requiereDivision,
          mensaje: rec.mensaje,
          tasaReprobacion: tasaRep,
          inscritosPrev: inscritos,
          tasaCrecimiento: crecimiento,
          tasaDesercion: desercion,
          reprobados: rep,
          _calcSteps: { paso1, paso2, paso3, paso4 }
        });
      }

      try {
        this.ngZone.run(() => {
          this.estimatedResults = results;
          this.showResults = true;
          try { this.cd.detectChanges(); } catch (e) { /* noop */ }
        });
      } catch (e) {
        this.estimatedResults = results;
        this.showResults = true;
      }
      return;
    }

    // fallback: previous behavior (keep compatibility)
    if (!this.periodoSeleccionado || !this.asignaturaSeleccionada) { alert('Seleccione periodo y asignatura'); return; }
    const selected = this.asignaturaSeleccionada!;
    const asigCode = selected.codigo || selected.codigo_asignatura || '';
    // obtener todos los historicos anteriores al periodo seleccionado para esta asignatura
    const relevantRows = this.getHistoricoBefore(asigCode, this.periodoSeleccionado);
    if (!relevantRows || relevantRows.length === 0) {
      alert('No se encontraron registros históricos anteriores al periodo seleccionado para esta asignatura.');
      return;
    }
    const mat = relevantRows.reduce((s, r) => s + Number(r.matriculados || 0), 0);
    const apr = relevantRows.reduce((s, r) => s + Number(r.aprobados || 0), 0);
    const approvedRate = mat ? apr / mat : 0.6;
    const suggested = Math.round(mat * (1 + (1 - approvedRate) * 0.1));
    this.sugerido = suggested;
    // default final assigned is suggested but not exceed capacity if provided
    this.finalAsignado = this.capacidadAula && this.capacidadAula > 0 ? Math.min(this.capacidadAula, this.sugerido) : this.sugerido;
  }

  // execute the calculation (bound to Calcular Estimación button)
  calcularEstimacion() {
    console.debug('[Estimacion] calcularEstimacion invoked');
    // validar que se haya seleccionado un periodo antes de calcular
    if (!this.periodoSeleccionado || (typeof this.periodoSeleccionado === 'string' && this.periodoSeleccionado.trim() === '')) {
      alert('Seleccione un periodo antes de calcular la estimación.');
      return;
    }
    // If the inscritosPrev is editable (no historic), require a non-zero value
    if (this.estimateMode === 'single' && this.inscritosEditable) {
      const val = Number(this.inscritosPrev || 0);
      if (!val || val === 0) {
        alert('Ingrese un número de inscritos previo distinto de 0 para calcular la estimación.');
        return;
      }
    }
    // delegate to estimar() to compute and show results
    this.estimar();
  }

  // handler when asignatura is selected from the UI
  onAsignaturaSelected(selected: Asignatura | null) {
    this.asignaturaSeleccionada = selected;
    console.debug('[Estimacion] onAsignaturaSelected', selected && selected.getDisplayName());
    if (!selected) return;
    const rawCode = (selected.codigo || selected.codigo_asignatura || '').toString();
    const code = this.normalizeCode(rawCode);
    // preferir agregados calculados a partir del histórico anterior al periodo seleccionado (si está definido)
    const agg = this.aggregateHistorico(code, this.periodoSeleccionado);
    if (agg) {
      // Para inscritosPrev usar el registro más reciente si existe
      const recent = this.getHistoricoBefore(code, this.periodoSeleccionado)[0];
      if (recent && recent.matriculados != null) {
        this.inscritosPrev = Number(recent.matriculados);
        if (recent.reprobados != null && Number(recent.matriculados) > 0) {
          this.tasaReprobacion = Math.round((Number(recent.reprobados) / Number(recent.matriculados)) * 100 * 100) / 100;
        }
        // historic exists -> make inscritosPrev readonly
        this.inscritosEditable = false;
      } else {
        this.inscritosPrev = Math.round(agg.avgInscritos);
        if (agg.avgInscritos && agg.avgInscritos > 0) {
          this.tasaReprobacion = Math.round((agg.avgReprobados / agg.avgInscritos) * 100 * 100) / 100;
        } else {
          this.tasaReprobacion = 0;
        }
        this.inscritosEditable = false;
      }
      this.tasaCrecimiento = Math.round(agg.avgCrecimientoPct * 100) / 100;
      this.tasaDesercion = Math.round(agg.avgDesercionPct * 100) / 100;
      this.reprobados = Math.round(agg.avgReprobados);
      console.debug('[Estimacion] onAsignaturaSelected - precargado desde agregados historico', { code, agg });
      return;
    }

    // fallback: intentar encontrar un registro individual por código o por nombre (si no se encontraron agregados)
    let recent: MatriculaHistorica | null = null;
    // primero, intentar por código usando solo historicos anteriores al periodo seleccionado
    if (code) {
      const before = this.getHistoricoBefore(code, this.periodoSeleccionado);
      if (before && before.length > 0) {
        recent = before[0];
        console.debug('[Estimacion] onAsignaturaSelected - found historico by code (before selected period)', code);
      }
    }

    // si no se encontró por código, buscar por nombre dentro de los historicos y quedarse con el último anterior al periodo seleccionado
    if (!recent) {
      const name = selected.getDisplayName() || '';
      const matches = this.historicoRecords.filter(h => {
        const display = (h['nombre_asignatura'] || h['nombre'] || '').toString();
        return display && display.toLowerCase() === name.toLowerCase();
      });
      if (matches && matches.length > 0) {
        // filtrar matches para quedarnos solo con los anteriores al periodo seleccionado
        const matchesBefore = matches.filter(m => {
          if (!this.periodoSeleccionado) return true;
          const [selAnioStr, selPerStr] = String(this.periodoSeleccionado).split('-');
          const selAnio = Number(selAnioStr || NaN);
          const selPerNum = Number(selPerStr);
          const ry = Number(m.anio || 0);
          const rper = String(m.periodo || '');
          const rperNum = Number(rper);
          if (!isNaN(selAnio) && ry < selAnio) return true;
          if (!isNaN(selAnio) && ry > selAnio) return false;
          if (!isNaN(selPerNum) && !isNaN(rperNum)) return rperNum < selPerNum;
          return String(rper) < String(selPerStr);
        }).sort((a, b) => {
          const ay = Number(a.anio || 0), by = Number(b.anio || 0);
          if (ay !== by) return by - ay;
          const ap = String(a.periodo || ''), bp = String(b.periodo || '');
          return bp.localeCompare(ap);
        });
        if (matchesBefore.length > 0) {
          recent = matchesBefore[0];
          console.debug('[Estimacion] onAsignaturaSelected - found historico by name (before selected period)', name);
        }
      }
    }

    if (recent) {
      this.inscritosPrev = recent.matriculados ?? this.inscritosPrev;
      // compute crecimiento vs previous if exists among records before the selected period
      const codeKey = this.normalizeCode((recent.codigo_asignatura || '').toString());
      if (codeKey) {
        const beforeRows = this.getHistoricoBefore(codeKey, this.periodoSeleccionado);
        if (beforeRows && beforeRows.length >= 2) {
          const prev = beforeRows[1];
          if (prev.matriculados && recent.matriculados && prev.matriculados > 0) {
            this.tasaCrecimiento = Math.round(((Number(recent.matriculados) - Number(prev.matriculados)) / Number(prev.matriculados)) * 100 * 100) / 100;
          }
        }
      }
      if (recent.matriculados != null && recent.cancelaciones != null && recent.matriculados > 0) {
        this.tasaDesercion = Math.round((Number(recent.cancelaciones) / Number(recent.matriculados)) * 100 * 100) / 100;
      }
      // preferir reprobados sobre repitentes si está disponible (compatibilidad con datos antiguos)
      this.reprobados = (recent.reprobados != null ? Number(recent.reprobados) : (recent.repitentes != null ? Number(recent.repitentes) : this.reprobados ?? 0));
      console.debug('[Estimacion] single - precargado desde historico (fallback)', { code, inscritos: this.inscritosPrev, crecimiento: this.tasaCrecimiento, desercion: this.tasaDesercion, reprobados: this.reprobados });
      // historic exists -> make inscritosPrev readonly
      this.inscritosEditable = false;
    } else {
      console.debug('[Estimacion] onAsignaturaSelected - no historico encontrado para', selected.getDisplayName(), 'code=', code);
      // no historico: set zeros and allow manual input for inscritosPrev
      this.inscritosPrev = 0;
      this.tasaCrecimiento = 0;
      this.tasaDesercion = 0;
      this.tasaReprobacion = 0;
      this.reprobados = 0;
      this.inscritosEditable = true;
    }
  }

  periodoAnterior(periodo: string) {
    // As requested: use the same periodo but previous year
    // e.g., for 2025-2 -> 2024-2
    const [anioStr, perStr] = periodo.split('-');
    const anio = Number(anioStr) - 1;
    const per = perStr;
    return `${anio}-${per}`;
  }

  // calcula cupos según la fórmula requerida por el usuario
  computeCupos(inscritosPrev: number, crecimientoPct: number, desercionPct: number, reprobados: number) {
    console.debug('[Estimacion] computeCupos inputs', { inscritosPrev, crecimientoPct, desercionPct, reprobados });
    // cupos_estimados = inscritos_pasado + (inscritos_pasado * crecimiento/100)
    let cupos = inscritosPrev + (inscritosPrev * (crecimientoPct / 100));
    // cupos_estimados = cupos_estimados - (cupos_estimados * deserción/100)
    cupos = cupos - (cupos * (desercionPct / 100));
    // cupos_estimados = cupos_estimados + reprobados
    cupos = cupos + reprobados;
    // redondear al entero más cercano
    const rounded = Math.max(0, Math.round(cupos));
    console.debug('[Estimacion] computeCupos result', rounded);
    return rounded;
  }

  // recomendar aula según cupos: busca aula más pequeña que cubra la demanda
recomendarAula(codigoAsignatura: string, cuposEstimados: number) {
  console.debug('[Estimacion] recomendarAula - cuposEstimados=', cuposEstimados, 'aulas disponibles=', this.aulas.length);

  // Lista de asignaturas que requieren Sala de computadores
  const codigosSalaCompu = [
      "ADM00106", "ADM00869", "ADM00884", "ADM01040", "ADM01042", "CAG00664", "CBS00530",
      "ING01179", "ING01181", "ING01183", "ING01184", "ING01185", "ING01186",
      "ING01187", "ING01188", "ING01189", "ING01190", "ING01191", "ING01192",
      "ING01194", "ING01196", "ING01200", "ING01201", "ING01210", "ING01286",
      "ING01287", "ING01288", "ING01291", "ING01292", "ING01293", "ING01294",
      "ING01295", "ING01299", "ING01301", "ING01303", "ING01310", "ING01316"
  ];

  const sorted = [...this.aulas].sort(
    (a, b) => Number(a.capacidad || 0) - Number(b.capacidad || 0)
  );

  const requiereSalaCompu = codigosSalaCompu.includes(codigoAsignatura?.toUpperCase());

  if (requiereSalaCompu) {
    console.debug('[Estimacion] Asignatura requiere Sala de computadores');

    // Tomar todas las salas cuyo nombre contenga "Sala de computadores"
    const salasCompu = sorted.filter(a =>
      a.nombre?.toLowerCase().includes('sala de computadores')
    );

    console.debug('[Estimacion] Salas de computadores encontradas:', salasCompu);

    if (salasCompu.length > 0) {

      // Buscar primero una sala que iguale o supere cupos
      const suitable = salasCompu.find(a =>
        Number(a.capacidad) >= cuposEstimados
      );

      if (suitable) {
        console.debug('[Estimacion] Se encontró sala compu con capacidad suficiente:', suitable);
        return {
          aula: suitable.nombre,
          capacidad: suitable.capacidad,
          grupos: 1,
          requiereDivision: false,
          mensaje: `Aula sugerida (Sala de computadores): ${suitable.nombre} (${suitable.capacidad} estudiantes)`
        };
      }

      // Si ninguna sala de computadores soporta los cupos → seguir flujo normal
      console.debug('[Estimacion] Ninguna sala compu soporta cupos → flujo normal');
    }
  }
  const suitable = sorted.find(a =>
    a.capacidad != null && Number(a.capacidad) >= cuposEstimados
  );

  if (suitable) {
    console.debug('[Estimacion] recomendarAula - suitable', suitable);
    return {
      aula: suitable.nombre,
      capacidad: suitable.capacidad,
      grupos: 1,
      requiereDivision: false,
      mensaje: `Aula sugerida: ${suitable.nombre} (${suitable.capacidad} estudiantes)`
    };
  }

  // Ninguna aula soporta → dividir en grupos
  const largest = sorted[sorted.length - 1];
  const grupos = Math.ceil(cuposEstimados / (Number(largest?.capacidad || 1)));

  console.debug('[Estimacion] recomendarAula - none suitable, largest=', largest, 'grupos=', grupos);
  return {
    aula: largest ? largest.nombre : 'N/A',
    capacidad: largest ? largest.capacidad : null,
    grupos,
    requiereDivision: true,
    mensaje: `Esta asignatura supera todas las aulas → Se proponen ${grupos} grupos.`
  };
}

  // Devuelve la capacidad del aula buscándola en el catálogo `this.aulas`.
  // Busca por nombre o por código; si no la encuentra, devuelve null.
  getAulaCapacidad(aulaIdentifier: string | null | undefined): number | null {

    if (!aulaIdentifier) return null;
    const key = (aulaIdentifier || '').toString();
    const found = this.aulas.find(a => (a.nombre && a.nombre === key) || (a.codigo && a.codigo === key));

    if (found && found.capacidad != null) return Number(found.capacidad);
    return null;
  }

  // Devuelve el nombre (display) de una asignatura buscando por código.
  // Si no se encuentra, retorna null.
  getAsignaturaNombre(codigoOrAny: string | null | undefined): string | null {

    if (!codigoOrAny) return null;
    const key = this.normalizeCode(String(codigoOrAny));
    const found = this.asignaturas.find(a => {
      const code = this.normalizeCode(String(a.codigo || a.codigo_asignatura || ''));
      if (code && code === key) return true;
      const name = (a.getDisplayName && a.getDisplayName()) ? String(a.getDisplayName()) : (a.nombre || '');
      if (name && this.normalizeCode(name) === key) return true;
      return false;
    });
    if (!found) return null;
    try {
      return (found.getDisplayName && found.getDisplayName()) ? found.getDisplayName() : (found.nombre || found.codigo || null);
    } catch (e) {
      return (found.nombre || found.codigo || null);
    }
  }

  async guardar() {
    if (this.finalAsignado == null) { alert('No hay un cupo asignado'); return; }
    if (!this.asignaturaSeleccionada) { alert('Seleccione una asignatura antes de guardar'); return; }
    const payload = {
      codigo_asignatura: this.asignaturaSeleccionada!.codigo || this.asignaturaSeleccionada!.codigo_asignatura,
      anio: Number(this.periodoSeleccionado.split('-')[0]),
      periodo: this.periodoSeleccionado.split('-')[1],
      cupos_calculados: this.finalAsignado,
      fecha: new Date().toISOString()
    };
    try {
      console.debug('[Estimacion] guardar - payload', payload);
      await firstValueFrom(this.estimSrv.create(payload));
      alert('La estimación se ha guardado correctamente');
      this.loadEstimaciones();
      // ocultar la vista de resultados al guardar y reiniciar campos
      this.resetForm();
    } catch (e) {
      console.error('Error saving estimation', e);
      const httpErr: any = e;
      // Interpret backend 409 (conflict) as "already exists"
      if (httpErr && (httpErr.status === 409 || (httpErr.error && typeof httpErr.error.message === 'string' && httpErr.error.message.toLowerCase().includes('ya existe')))) {
        alert('Ya existe una estimación para esta asignatura y periodo.');
      } else {
        alert('Error guardando estimación');
      }
    }
  }

  // Inicia edición de una fila de resultados
  startEditRow(row: any) {
    try {
      row._orig = { ...row };
    } catch (e) {
      row._orig = JSON.parse(JSON.stringify(row));
    }
    row._editing = true;
  }

  // Cancela la edición y restaura valores originales
  cancelEditRow(row: any) {
    if (row._orig) {
      Object.keys(row._orig).forEach(k => row[k] = row._orig[k]);
      delete row._orig;
    }
    row._editing = false;
  }

  // Guarda una fila de estimación individual usando el servicio createEstimacion
  async saveRowEstimacion(row: any) {
    if (this.periodoSeleccionado === null || this.periodoSeleccionado === '') {
      alert('Seleccione un periodo antes de guardar.');
      return;
    }
    // determinar codigo_asignatura: preferir campo en fila, sino intentar mapear por nombre
    let codigo = row.codigo_asignatura || row.codigo || null;
    if (!codigo) {
      // intentar buscar en asignaturas por display name
      const name = (row.asignatura || '').toString().toLowerCase();
      const found = this.asignaturas.find(a => (a.getDisplayName() || '').toString().toLowerCase() === name || ((a.codigo || a.codigo_asignatura || '').toString() === (row.asignatura || '')));
      if (found) codigo = found.codigo || found.codigo_asignatura || null;
    }

    if (!codigo) {
      alert('No se pudo determinar el código de la asignatura para guardar. Asegúrese de que la asignatura exista en el catálogo.');
      return;
    }

    // periodo/anho: preferir los valores en la fila si existen, sino usar periodoSeleccionado
    let anio: number | null = null;
    let periodoStr: string | null = null;
    if (row && (row.anio !== undefined && row.anio !== null)) {
      anio = Number(row.anio);
    } else if (this.periodoSeleccionado && this.periodoSeleccionado.includes('-')) {
      const parts = this.periodoSeleccionado.split('-');
      anio = Number(parts[0]);
    }
    if (row && (row.periodo !== undefined && row.periodo !== null)) {
      periodoStr = String(row.periodo);
    } else if (this.periodoSeleccionado && this.periodoSeleccionado.includes('-')) {
      const parts = this.periodoSeleccionado.split('-');
      periodoStr = parts[1];
    }

    const payload: any = {
      codigo_asignatura: codigo,
      anio: anio,
      periodo: periodoStr,
      cupos_calculados: row.cupos ?? null,
      aula: row.aula ?? null,
      capacidad: row.capacidad ?? null,
      cantidad_grupos: row.grupos ?? null,
      fecha: new Date().toISOString()
    };

    try {
      this.loading = true;
      console.debug('[Estimacion] saveRowEstimacion payload=', payload);
      await firstValueFrom(this.estimSrv.createEstimacion(payload));
      alert('Fila guardada correctamente');
      row._editing = false;
      if (row._orig) delete row._orig;
      // refrescar listado de estimaciones guardadas
      await this.loadEstimaciones();
      // If we're in 'all' mode, only hide/remove the saved row from the results
      // instead of closing the whole estimacion module. Otherwise, reset the form.
      if (this.estimateMode === 'all') {
        try {
          const idx = this.estimatedResults.indexOf(row);
          if (idx >= 0) this.estimatedResults.splice(idx, 1);
        } catch (e) { /* ignore */ }
        // if no more results, hide the results section
        if (!this.estimatedResults || this.estimatedResults.length === 0) this.showResults = false;
        // ensure change detection runs inside Angular zone
        try { this.ngZone.run(() => { try { this.cd.detectChanges(); } catch (_) { } }); } catch (_) { try { this.cd.detectChanges(); } catch (_) { } }
      } else {
        // ocultar resultados tras guardar una fila y reiniciar campos
        try { this.ngZone.run(() => { this.resetForm(); try { this.cd.detectChanges(); } catch (_) { } }); } catch (e) { this.resetForm(); try { this.cd.detectChanges(); } catch (_) { } }
      }
    } catch (err) {
      console.error('Error guardando fila de estimación', err);
      const httpErrRow: any = err;
      if (httpErrRow && (httpErrRow.status === 409 || (httpErrRow.error && typeof httpErrRow.error.message === 'string' && httpErrRow.error.message.toLowerCase().includes('ya existe')))) {
        alert('Ya existe una estimación para esta asignatura y periodo.');
      } else {
        alert('Error guardando la fila de estimación');
      }
    } finally {
      this.loading = false;
    }
  }

  // Guarda todas las estimaciones visibles en estimatedResults (modo 'all').
  // Realiza las solicitudes secuencialmente y elimina/oculta las filas que se guardan o ya existen.
  async saveAllEstimated() {
    if (!this.estimatedResults || this.estimatedResults.length === 0) { alert('No hay resultados para guardar'); return; }
    if (!confirm('¿Desea guardar todas las estimaciones mostradas?')) return;
    this.loading = true;
    let saved = 0, skipped = 0, failed = 0;
    const failures: any[] = [];
    // iterate over a snapshot because we'll mutate estimatedResults during the loop
    const rows = [...this.estimatedResults];
    for (const row of rows) {
      // build payload similarly to saveRowEstimacion
      let codigo = row.codigo_asignatura || row.codigo || null;
      if (!codigo) {
        const name = (row.asignatura || row.nombre || '').toString().toLowerCase();
        const found = this.asignaturas.find(a => (a.getDisplayName() || '').toString().toLowerCase() === name || ((a.codigo || a.codigo_asignatura || '').toString() === (row.asignatura || '')));
        if (found) codigo = found.codigo || found.codigo_asignatura || null;
      }
      if (!codigo) { failed++; failures.push({ row, reason: 'codigo_no_determinado' }); continue; }

      let anio: number | null = null;
      let periodoStr: string | null = null;
      if (row && (row.anio !== undefined && row.anio !== null)) anio = Number(row.anio);
      else if (this.periodoSeleccionado && this.periodoSeleccionado.includes('-')) anio = Number(this.periodoSeleccionado.split('-')[0]);
      if (row && (row.periodo !== undefined && row.periodo !== null)) periodoStr = String(row.periodo);
      else if (this.periodoSeleccionado && this.periodoSeleccionado.includes('-')) periodoStr = this.periodoSeleccionado.split('-')[1];

      const payload: any = {
        codigo_asignatura: codigo,
        anio: anio,
        periodo: periodoStr,
        cupos_calculados: row.cupos ?? null,
        aula: row.aula ?? null,
        capacidad: row.capacidad ?? null,
        cantidad_grupos: row.grupos ?? null,
        fecha: new Date().toISOString()
      };

      try {
        await firstValueFrom(this.estimSrv.createEstimacion(payload));
        saved++;
        // remove row from view
        const idx = this.estimatedResults.indexOf(row);
        if (idx >= 0) this.estimatedResults.splice(idx, 1);
        // ensure UI updates for each removal
        try { this.ngZone.run(() => { try { this.cd.detectChanges(); } catch (_) { } }); } catch (_) { try { this.cd.detectChanges(); } catch (_) { } }
      } catch (err: any) {
        // handle duplicate (409) as skipped
        if (err && (err.status === 409 || (err.error && typeof err.error.message === 'string' && err.error.message.toLowerCase().includes('ya existe')))) {
          skipped++;
          // remove from view since it's already present in DB
          const idx2 = this.estimatedResults.indexOf(row);
          if (idx2 >= 0) this.estimatedResults.splice(idx2, 1);
          try { this.ngZone.run(() => { try { this.cd.detectChanges(); } catch (_) { } }); } catch (_) { try { this.cd.detectChanges(); } catch (_) { } }
        } else {
          failed++;
          failures.push({ row, error: err });
        }
      }
    }
        this.resetForm();


    try { await this.loadEstimaciones(); } catch (e) { /* ignore */ }
    this.loading = false;

    let msg = `Guardadas: ${saved}. Omitidas (ya existían): ${skipped}. Fallidas: ${failed}.`;
    if (failed > 0) msg += ' Revisa la consola para detalles de las fallas.';
    alert(msg);
  }

  /**
   * Edita una fila de estimación: captura los campos esperados y llama al endpoint
   * de actualización. Usa el id de la fila como identificador.
   */
  async editRowEstimacion(row: any) {
    if (!row) return;
    if (row.id === undefined || row.id === null) {
      alert('La fila no tiene id. Use Guardar para crear una nueva estimación.');
      return;
    }

    const payload: any = {
      codigo_asignatura: row.codigo_asignatura || row.codigo || null,
      anio: row.anio != null ? Number(row.anio) : null,
      periodo: row.periodo != null ? String(row.periodo) : null,
      aula: row.aula ?? null,
      cantidad_grupos: row.cantidad_grupos ?? row.grupos ?? null,
      cupos_calculados: row.cupos_calculados ?? row.cupos ?? null,
    };
    // Validación: verificar que la capacidad del aula * cantidad_grupos alcance los cupos estimados
    try {
      const capacidadFromRow = row.capacidad != null ? Number(row.capacidad) : null;
      const capacidadFromAula = this.getAulaCapacidad(payload.aula);
      const capacidad = capacidadFromRow != null ? capacidadFromRow : (capacidadFromAula != null ? capacidadFromAula : null);
      const grupos = (payload.cantidad_grupos != null && !isNaN(Number(payload.cantidad_grupos))) ? Number(payload.cantidad_grupos) : ((row.grupos != null && !isNaN(Number(row.grupos))) ? Number(row.grupos) : 1);
      const cuposEstimados = payload.cupos_calculados != null ? Number(payload.cupos_calculados) : 0;

      if (capacidad != null) {
        const totalSeats = capacidad * (grupos > 0 ? grupos : 1);
        if (cuposEstimados > totalSeats) {
          alert(`La capacidad disponible (${capacidad} por aula × ${grupos} grupo(s) = ${totalSeats}) es inferior a los ${cuposEstimados} cupos estimados. No se permite editar hasta ajustar aula o grupos.`);
          return;
        }
      }
      // si capacidad no está disponible, no bloqueamos la edición (no hay forma de verificar)
    } catch (valErr) {
      console.warn('Error validando capacidad antes de editar:', valErr);
      // No bloquear si la validación falla inesperadamente
    }
    console.log('[Estimacion] editRowEstimacion - payload preparado', payload);
    try {
      this.loading = true;
      console.debug('[Estimacion] editRowEstimacion payload=', payload, 'id=', row.id);
      // la firma del servicio es updateEstimacion(id, payload)
      await firstValueFrom(this.estimSrv.updateEstimacion(row.id, payload));
      alert('Estimación actualizada correctamente');
      row._editing = false;
      if (row._orig) delete row._orig;
      await this.loadEstimaciones();
    } catch (err) {
      console.error('Error actualizando estimación', err);
      alert('Error actualizando la estimación');
    } finally {
      this.loading = false;
    }
  }

  // Añade una fila de results a la tabla inferior (addedEstimations)
  addToCart(row: any) {
    // clonar valores importantes para evitar referencia directa
    const codigo = row.codigo_asignatura || row.codigo || null;
    if (!codigo) {
      alert('No se encuentra el código de la asignatura. No se puede agregar.');
      return;
    }
    // evitar duplicados por código
    const exists = this.addedEstimations.some(r => (r.codigo_asignatura || r.codigo) === codigo);
    if (exists) { alert('Esta asignatura ya fue agregada a la tabla inferior.'); return; }
    const copy = { ...row };
    // asegurar que tenga codigo_asignatura
    copy.codigo_asignatura = codigo;
    copy._editing = false;
    this.addedEstimations.push(copy);
  }

  removeFromCart(row: any) {
    const idx = this.addedEstimations.indexOf(row);
    if (idx >= 0) this.addedEstimations.splice(idx, 1);
  }

  // Elimina una estimación persistida (intenta llamar al endpoint delete)
  async deleteEstimation(row: any) {
    console.debug('[Estimacion] deleteEstimation - row=', row);
    if (!confirm('¿Eliminar esta estimación de la base de datos? Esta acción es irreversible.')) return;
    const payload = {
      codigo_asignatura: row.codigo_asignatura || row.codigo || null,
      anio: row.anio || (this.periodoSeleccionado && this.periodoSeleccionado.split('-')[0]) || null,
      periodo: row.periodo || (this.periodoSeleccionado && this.periodoSeleccionado.split('-')[1]) || null
    };
    try {
      this.loading = true;
      await firstValueFrom(this.estimSrv.deleteEstimacion(payload));
      alert('Estimación eliminada');
      this.loadEstimaciones();
    } catch (err) {
      console.error('Error eliminando estimación', err);
      alert('Error eliminando la estimación');
    } finally {
      this.loading = false;
    }
  }

  // Guarda todas las estimaciones agregadas (envía cada payload al endpoint)
  async saveAllAddedEstimations() {
    if (!this.addedEstimations || this.addedEstimations.length === 0) { alert('No hay estimaciones agregadas para guardar.'); return; }
    if (!confirm(`Se guardarán ${this.addedEstimations.length} estimación(es). Continuar?`)) return;
    this.loading = true;
    const results: Array<{ ok: boolean; row: any; error?: any }> = [];
    for (const r of this.addedEstimations) {
      // preparar payload igual que saveRowEstimacion
      const codigo = r.codigo_asignatura || r.codigo || null;
      const payload: any = {
        codigo_asignatura: codigo,
        anio: this.periodoSeleccionado && this.periodoSeleccionado.includes('-') ? Number(this.periodoSeleccionado.split('-')[0]) : null,
        periodo: this.periodoSeleccionado && this.periodoSeleccionado.includes('-') ? this.periodoSeleccionado.split('-')[1] : null,
        cupos_calculados: r.cupos ?? null,
        aula: r.aula ?? null,
        capacidad: r.capacidad ?? null,
        grupos: r.grupos ?? null,
        fecha: new Date().toISOString()
      };
      try {
        await firstValueFrom(this.estimSrv.createEstimacion(payload));
        results.push({ ok: true, row: r });
      } catch (err) {
        results.push({ ok: false, row: r, error: err });
      }
    }
    this.loading = false;
    const failed = results.filter(x => !x.ok);
    if (failed.length === 0) {
      alert('Todas las estimaciones se guardaron correctamente.');
      this.addedEstimations = [];
      this.loadEstimaciones();
      // ocultar resultados tras guardar en lote y reiniciar campos
      this.resetForm();
    } else {
      alert(`${failed.length} estimación(es) fallaron al guardar. Revisa la consola para más detalles.`);
      console.error('Errores al guardar estimaciones en lote:', failed);
      // quitar las que sí se guardaron
      this.addedEstimations = results.filter(x => !x.ok).map(x => x.row);
      this.loadEstimaciones();
      // también ocultar resultados aunque hubo fallos, para consistencia de la vista
      this.resetForm();
    }
  }

  async loadEstimaciones() {
    try {
      console.debug('[Estimacion] loadEstimaciones - fetching');
      // use refreshList() to force a new request and avoid returning a cached observable
      // (the service caches list() with shareReplay). This ensures the "Actualizar" button actually reloads.
      let data: any[] = [];
      try {
        data = await firstValueFrom(this.estimSrv.refreshList());
      } catch (e) {
        console.warn('[Estimacion] refreshList failed, falling back to cached list()', e);
        data = await firstValueFrom(this.estimSrv.list());
      }
      this.estimaciones = data || [];
      console.debug('[Estimacion] loadEstimaciones - count', this.estimaciones.length);
    } catch (e) { console.error('Error loading estimaciones', e); }
  }

  get totalEstimacionesPages(): number {
    const total = Math.max(1, Math.ceil((this.estimaciones?.length || 0) / this.pageSize));
    return total;
  }

  get pagedEstimaciones() {
    const start = (this.estimacionesPage - 1) * this.pageSize;
    const end = start + this.pageSize;
    return (this.estimaciones || []).slice(start, end);
  }

  setEstimacionesPage(n: number) {
    if (!n || n < 1) n = 1;
    if (n > this.totalEstimacionesPages) n = this.totalEstimacionesPages;
    this.estimacionesPage = n;
  }

  get estimacionesPageNumbers(): Array<number | string> {
    return this.getPageButtons(this.totalEstimacionesPages, this.estimacionesPage);
  }

  /**
   * Return an array of page tokens to render in the pagination control.
   * Tokens are either numbers (page indices) or the string '...' to indicate truncation.
   * Behavior mirrors other components: compact truncation for many pages.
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
    // middle
    out.push(1);
    out.push('...');
    out.push(current - 1);
    out.push(current);
    out.push(current + 1);
    out.push('...');
    out.push(total);
    return out;
  }

  cancelar() {
    this.sugerido = null;
    this.finalAsignado = null;
    this.showResults = false;
    console.debug('[Estimacion] cancelar - limpiar resultados');
  }
}
