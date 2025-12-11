import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';

interface LoadingState {
  active: boolean;
  message?: string | null;
}

@Injectable({ providedIn: 'root' })
export class LoadingService {
  private _state: BehaviorSubject<LoadingState> = new BehaviorSubject<LoadingState>({ active: false, message: null });
  state$ = this._state.asObservable();

  // convenience observable kept for backward compat (true/false)
  get loading$(): Observable<boolean> {
    return this._state.asObservable().pipe(map((s: LoadingState) => s.active));
  }

  show(message?: string | null) {
    this._state.next({ active: true, message: message || null });
  }

  setMessage(message?: string | null) {
    const cur = this._state.getValue();
    this._state.next({ active: cur.active, message: message || null });
  }

  hide() {
    this._state.next({ active: false, message: null });
  }
}
