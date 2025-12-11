import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError, shareReplay } from 'rxjs/operators';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class HistoricoService {
  private baseUrl: string;
  private _list$: Observable<any[]> | null = null;
  constructor(private http: HttpClient) {
    const api = (environment.apiUrl || '').replace(/\/$/, '');
    this.baseUrl = api;
  }

  // Fetch historical matriculas
  list(): Observable<any[]> {
    if (this._list$) return this._list$;
    const url = this.baseUrl ? `${this.baseUrl}/api/getMatriculasHistoricas` : 'php/historico_api.php?action=getMatriculasHistoricas';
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
  /**
   * Batch lookup: accepts an array of { codigo_asignatura, anio, periodo } and returns matching rows
   */
  getMatriculasHistoricasCAP(queries: Array<{ codigo_asignatura: string; anio: number; periodo: number }>) {
    if (this.baseUrl) return this.http.post<any[]>(`${this.baseUrl}/api/getMatriculasHistoricasCAP`, queries || []);
    return this.http.post<any[]>('php/historico_api.php?action=getMatriculasHistoricasCAP', queries || []);
  }

  /** Create a new matricula historica. Accepts payload with expected fields. */
  createMatriculasHistoricas(payload: any) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/createMatriculaHistorica`, payload);
    return this.http.post<any>('php/historico_api.php?action=createMatriculaHistorica', payload);
  }

  /** Update an existing matricula historica by id. */
  updateMatriculasHistoricas(id: number | string, body: any) {
    if (this.baseUrl) return this.http.put<any>(`${this.baseUrl}/api/updateMatriculaHistorica/${id}`, body);
    return this.http.put<any>(`php/historico_api.php?action=updateMatriculaHistorica&id=${id}`, body);
  }

  /**
   * Batch create: accepts an array of payload objects and posts to the batch endpoint.
   */
  createMatriculasHistoricasBatch(payloads: any[]) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/createMatriculasHistoricas`, payloads || []);
    return this.http.post<any>('php/historico_api.php?action=createMatriculasHistoricas', payloads || []);
  }

  /**
   * Batch update: accepts an array of objects each containing at least an `id` and the fields to update.
   */
  updateMatriculasHistoricasBatch(items: any[]) {
    if (this.baseUrl) return this.http.put<any>(`${this.baseUrl}/api/updateMatriculasHistoricas`, items || []);
    return this.http.put<any>('php/historico_api.php?action=updateMatriculasHistoricas', items || []);
  }
}
