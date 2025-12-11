import { Injectable } from '@angular/core';
import { firstValueFrom, BehaviorSubject } from 'rxjs';
import { LoadingService } from './loading.service';
import { AsignaturasService } from './asignaturas-service';
import { AulasService } from './aulas-service';
import { HistoricoService } from './historico-service';
import { HistorialCambiosService } from './historial-cambios-service';
import { EstimacionService } from './estimacion-service';
import { UsuariosService } from './usuarios-service';

@Injectable({ providedIn: 'root' })
export class DataLoaderService {
  private _loaded: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  loaded$ = this._loaded.asObservable();
  constructor(
    private loading: LoadingService,
    private asigSrv: AsignaturasService,
    private aulasSrv: AulasService,
    private histSrv: HistoricoService,
    private historialCambiosSrv: HistorialCambiosService,
    private estimSrv: EstimacionService,
    private usuariosSrv: UsuariosService
  ) {}

  /**
   * Load core app data sequentially while showing the global loading overlay.
   * Fetch order: asignaturas -> aulas -> historico -> estimaciones -> usuarios
   */
  async loadAllSequentially(): Promise<void> {
    try {
  this.loading.show('Cargando datos (0/6)...');
  console.debug('[DataLoader] Starting sequential load');

  console.debug('[DataLoader] Loading asignaturas');
  this.loading.setMessage('Cargando asignaturas (1/5)...');
  await firstValueFrom(this.asigSrv.list());

  console.debug('[DataLoader] Loading aulas');
  this.loading.setMessage('Cargando aulas (2/6)...');
  await firstValueFrom(this.aulasSrv.list());

  console.debug('[DataLoader] Loading historico');
  this.loading.setMessage('Cargando histórico (3/6)...');
  await firstValueFrom(this.histSrv.list());

  console.debug('[DataLoader] Loading historial cambios');
  this.loading.setMessage('Cargando historial de cambios (4/6)...');
  await firstValueFrom(this.historialCambiosSrv.list());

  console.debug('[DataLoader] Loading estimaciones');
  this.loading.setMessage('Cargando estimaciones (5/6)...');
  await firstValueFrom(this.estimSrv.list());

  console.debug('[DataLoader] Loading usuarios');
  this.loading.setMessage('Cargando usuarios (6/6)...');
  await firstValueFrom(this.usuariosSrv.list());

  console.debug('[DataLoader] All core data loaded');
  this.loading.setMessage('Datos cargados.');
    } catch (e) {
      console.error('[DataLoader] Error loading core data', e);
      // keep going: hide loader and let components handle missing data/errors
    } finally {
      this.loading.hide();
      try { this._loaded.next(true); } catch (e) { /* noop */ }
    }
  }

  /**
   * Wait until loader has completed (loaded$ emits true) or until timeout (ms).
   * Resolves when loaded or when timeout elapses.
   */
  waitForLoaded(timeoutMs = 3000): Promise<void> {
    return new Promise<void>((resolve) => {
      const sub = this.loaded$.subscribe(v => {
        if (v) {
          try { sub.unsubscribe(); } catch (e) { /* noop */ }
          resolve();
        }
      });
      // fallback timeout
      setTimeout(() => {
        try { sub.unsubscribe(); } catch (e) { /* noop */ }
        resolve();
      }, timeoutMs);
    });
  }
}
