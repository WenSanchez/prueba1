import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError, shareReplay } from 'rxjs/operators';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class EstimacionService {
  private baseUrl: string;
  private _list$: Observable<any[]> | null = null;
  constructor(private http: HttpClient) {
    const api = (environment.apiUrl || '').replace(/\/$/, '');
    this.baseUrl = api;
  }

  // list saved estimations
  list(): Observable<any[]> {
    if (this._list$) return this._list$;
    const url = this.baseUrl ? `${this.baseUrl}/api/getCuposEstimados` : 'php/estimacion_api.php?action=getCuposEstimados';
    this._list$ = this.http.get<any[]>(url).pipe(
      shareReplay(1),
      catchError(err => { this._list$ = null; throw err; })
    );
    return this._list$;
  }

  refreshList(): Observable<any[]> {
    this._list$ = null;
    return this.list();
  }

  getCachedList(): Observable<any[]> | null {
    return this._list$;
  }

  create(payload: any) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/createCupoEstimado`, payload);
    return this.http.post<any>('php/estimacion_api.php?action=createCupoEstimado', payload);
  }

  /**
   * Crear una estimación (endpoint nuevo /api/createEstimacion)
   * Usado por la UI para guardar una fila de estimación individual.
   */
  createEstimacion(payload: any) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/createEstimacion`, payload);
    return this.http.post<any>('php/estimacion_api.php?action=createEstimacion', payload);
  }

  // Actualiza una estimación existente por ID
  updateEstimacion(id: string | number, payload: any) {
    const idEnc = encodeURIComponent(String(id));
    if (this.baseUrl) return this.http.put<any>(`${this.baseUrl}/api/updateEstimacion/${idEnc}`, payload);
    return this.http.post<any>(`php/estimacion_api.php?action=updateEstimacion&id=${idEnc}`, payload);
  }

  // eliminar una estimación por codigo+periodo (endpoint opcional /api/deleteEstimacion)
  deleteEstimacion(payload: any) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/deleteEstimacion`, payload);
    return this.http.post<any>('php/estimacion_api.php?action=deleteEstimacion', payload);
  }
}
