import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule, NgIf, NgForOf } from '@angular/common';
import { HistorialCambiosService } from '../../services/historial-cambios-service';
import { DataLoaderService } from '../../services/data-loader.service';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-historial-cambios',
  standalone: true,
  imports: [CommonModule, NgIf, NgForOf],
  templateUrl: './historial-cambios.html',
  styleUrls: ['./historial-cambios.css'],
})
export class HistorialCambiosComponent implements OnInit {
  historial: any[] = [];
  loading = false;

  constructor(private svc: HistorialCambiosService, private dataLoader: DataLoaderService, private cdr: ChangeDetectorRef) { }

  ngOnInit(): void {
    this.initFromCacheOrFallback();
  }

  private async initFromCacheOrFallback() {
    try {
      // wait briefly for global DataLoader prefetch
      try { await this.dataLoader.waitForLoaded(3000); } catch (_) { /* timeout -> fallback */ }

      const cached = this.svc.getCachedList();
      if (cached) {
        try {
          const data = await firstValueFrom(cached);
          this.historial = data || [];
          this.loading = false;
          try { this.cdr.detectChanges(); } catch (_) { }
          return;
        } catch (err) {
          console.warn('[HistorialCambios] error reading cached list, falling back', err);
        }
      }

      // fallback to existing subscription-based fetch
      this.fetchHistorial();
    } catch (err) {
      console.error('[HistorialCambios] initFromCacheOrFallback error', err);
      this.fetchHistorial();
    }
  }

  fetchHistorial() {
    console.log('[HistorialCambios] Fetching historial cambios...');
    this.loading = true;
    this.svc.list().subscribe({
      next: (data) => {
        this.historial = data;
        this.loading = false;
      },
      error: (err) => {
        console.error('Error al cargar historial:', err);
        this.loading = false;
      }
    });
  }

  eliminarRegistrosAntiguos() {
    if (confirm('¿Está seguro de eliminar registros mayores a 30 días?')) {
      this.svc.eliminarAntiguos(30).subscribe({
        next: (response: any) => {
          alert(`Se eliminaron ${response.eliminados} registros`);
          this.fetchHistorial(); // Recargar la tabla
        },
        error: (err) => {
          console.error('Error:', err);
          alert('Error al eliminar registros');
        }
      });
    }
  }
}