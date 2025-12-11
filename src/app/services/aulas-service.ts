import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { catchError, shareReplay } from 'rxjs/operators';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class AulasService {
  private baseUrl: string;
  private _list$: Observable<any[]> | null = null;

  constructor(private http: HttpClient) {
    const api = (environment.apiUrl || '').replace(/\/$/, '');
    this.baseUrl = api;
  }

  list(): Observable<any[]> {
    if (this._list$) return this._list$;
    const url = this.baseUrl ? `${this.baseUrl}/api/getAulas` : 'php/aulas_api.php?action=list';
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

  create(payload: { nombre: string; capacidad: number; ubicacion: string}) {
    if (this.baseUrl) return this.http.post<any>(`${this.baseUrl}/api/createAula`, payload);
    return this.http.post<any>('php/aulas_api.php?action=create', payload);
  }

  update(id: string, payload: { nombre?: string; capacidad?: number; ubicacion?: string}) {
    if (this.baseUrl) return this.http.put<any>(`${this.baseUrl}/api/updateAula/${encodeURIComponent(id)}`, payload);
    return this.http.post<any>(`php/aulas_api.php?action=update&id=${encodeURIComponent(id)}`, payload);
  }

  delete(id: string) {
    if (this.baseUrl) return this.http.delete<any>(`${this.baseUrl}/api/deleteAula/${encodeURIComponent(id)}`, {});
    return this.http.post<any>(`php/aulas_api.php?action=delete&id=${encodeURIComponent(id)}`, {});
  }
}
