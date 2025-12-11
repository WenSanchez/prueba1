import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';
import { catchError, shareReplay } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class HistorialCambiosService {
  private baseUrl: string;
  private _list$: Observable<any[]> | null = null;

  constructor(private http: HttpClient) {
    const api = (environment.apiUrl || '').replace(/\/$/,'');
    this.baseUrl = api;
  }

  list(): Observable<any[]> {
    if (this._list$) return this._list$;
    const url = `${this.baseUrl}/api/historial`;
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

  eliminarAntiguos(dias: number = 30) {
    return this.http.delete<any>(`${this.baseUrl}/api/historial/antiguos?dias=${dias}`);
  }
}
