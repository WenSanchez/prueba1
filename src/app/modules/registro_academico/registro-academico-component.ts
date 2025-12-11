import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AulasService } from '../../services/aulas-service';
import { HistoricoService } from '../../services/historico-service';
import { EstimacionService } from '../../services/estimacion-service';
import { AsignaturasService } from '../../services/asignaturas-service';
import { Asignatura } from '../../models/asignatura';
import { Aula } from '../../models/aula';

@Component({
  selector: 'app-registro-academico',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './registro-academico.html',
  styleUrls: ['./registro-academico.css']
})
export class RegistroAcademicoComponent implements OnInit {
  loading = false;
  statusMessage = '';

  constructor(
    private aulasSrv: AulasService,
    private histSrv: HistoricoService,
    private estimSrv: EstimacionService,
    private asigSrv: AsignaturasService
  ) {}

  ngOnInit(): void {}

  private async saveJsonAsXlsx(data: any[], fileName: string) {
    console.log('Exportando datos:', data); // DEBUG LOG
    if (!data || data.length === 0) {
      alert('No hay datos para exportar.');
      return;
    }
    try {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      XLSX.writeFile(wb, fileName);
      console.log('Archivo exportado:', fileName); // DEBUG LOG
    } catch (e) {
      console.error('Error exportando XLSX', e);
      alert('Error exportando archivo. Revisa la consola.');
    }
  }

  async exportAulas() {
    this.loading = true;
    this.statusMessage = 'Exportando aulas...';
    try {
      const data: any = await firstValueFrom(this.aulasSrv.list());
      const rows = (data || []).map((r: any) => ({
        nombre: r.nombre || null,
        capacidad: r.capacidad || null,
        ubicacion: r.ubicacion || null
      }));
      const name = `aulas_export_${new Date().toISOString().slice(0,19).replace(/[:T]/g,'_')}.xlsx`;
      await this.saveJsonAsXlsx(rows, name);
      console.log('Aulas exportadas:', name); // DEBUG LOG
      this.loading = false;

      this.statusMessage = 'Aulas exportadas.';
      console.log(this.statusMessage);
    } catch (e) {
      console.error(e);
      this.statusMessage = 'Error exportando aulas.';
    } finally {
      this.loading = false;
    }
  }

  async exportAnalisisHistorico() {
    console.log('Exportando análisis histórico...'); // DEBUG LOG
    this.loading = true;
    this.statusMessage = 'Exportando análisis histórico...';
    try {
      const data: any = await firstValueFrom(this.histSrv.list());
      // intentar resolver nombres usando el catálogo local de asignaturas
      let asignMap: Record<string, Asignatura> = {};
      try {
        const asigsRaw: any = await firstValueFrom(this.asigSrv.list());
        const asigs = (asigsRaw || []).map((a: any) => Asignatura.fromDto(a));
        for (const a of asigs) {
          const key = (a.codigo || a.codigo_asignatura || '').toString().trim().toUpperCase();
          if (key) asignMap[key] = a;
        }
      } catch (e) {
        console.warn('[RegistroAcademico] no se pudo cargar catalogo de asignaturas para resolver nombres (historico)', e);
      }

      const rows = (data || []).map((r: any) => {
        const codigo = (r.codigo_asignatura || r.codigo || '') as string;
        const key = (codigo || '').toString().trim().toUpperCase();
        let nombre = r.nombre_asignatura || r.nombre || null;
        if ((!nombre || nombre === null) && key && asignMap[key]) {
          try { nombre = asignMap[key].getDisplayName(); } catch (e) { nombre = asignMap[key].nombre || asignMap[key].codigo || null; }
        }
        return {
          codigo_asignatura: codigo || null,
          nombre_asignatura: nombre,
          anio: r.anio || null,
          periodo: r.periodo || null,
          matriculados: r.matriculados || null,
          aprobados: r.aprobados || null,
          cancelaciones: r.cancelaciones || null,
          reprobados: r.reprobados ?? r.repitentes ?? null
        };
      });
      const name = `historico_export_${new Date().toISOString().slice(0,19).replace(/[:T]/g,'_')}.xlsx`;
      await this.saveJsonAsXlsx(rows, name);
      this.statusMessage = 'Análisis histórico exportado.';
    } catch (e) {
      console.error(e);
      this.statusMessage = 'Error exportando análisis histórico.';
    } finally {
      this.loading = false;
    }
  }

  async exportEstimacionCupos() {
    this.loading = true;
    this.statusMessage = 'Exportando estimación de cupos...';
    try {
      const data: any = await firstValueFrom(this.estimSrv.list());
      // intentar resolver nombres usando el catálogo de asignaturas del modelo
      let asignMap: Record<string, Asignatura> = {};
      try {
        const asigsRaw: any = await firstValueFrom(this.asigSrv.list());
        const asigs = (asigsRaw || []).map((a: any) => Asignatura.fromDto(a));
        for (const a of asigs) {
          const key = (a.codigo || a.codigo_asignatura || '').toString().trim().toUpperCase();
          if (key) asignMap[key] = a;
        }
      } catch (e) {
        // si falló la carga del catálogo, seguimos usando los nombres que vengan en los registros
        console.warn('[RegistroAcademico] no se pudo cargar catalogo de asignaturas para resolver nombres', e);
      }

      // cargar catálogo de aulas local para resolver capacidades cuando no vengan en la fila
      let aulaMap: Record<string, Aula> = {};
      try {
        const aulasRaw: any = await firstValueFrom(this.aulasSrv.list());
        const aulas = (aulasRaw || []).map((a: any) => Aula.fromDto(a));
        for (const au of aulas) {
          const nameKey = (au.nombre || '').toString().trim().toUpperCase();
          const codeKey = (au.codigo || '').toString().trim().toUpperCase();
          if (nameKey) aulaMap[nameKey] = au;
          if (codeKey) aulaMap[codeKey] = au;
        }
      } catch (e) {
        console.warn('[RegistroAcademico] no se pudo cargar catalogo de aulas para resolver capacidades', e);
      }

      const rows = (data || []).map((r: any) => {
        const codigo = (r.codigo_asignatura || r.codigo || '') as string;
        const key = (codigo || '').toString().trim().toUpperCase();
        let nombre = r.nombre_asignatura || r.nombre || null;
        if ((!nombre || nombre === null) && key && asignMap[key]) {
          try { nombre = asignMap[key].getDisplayName(); } catch (e) { nombre = asignMap[key].nombre || asignMap[key].codigo || null; }
        }
        // intentar resolver capacidad desde catálogo local de aulas si no viene en el registro
        let capacidadVal: any = r.capacidad != null ? r.capacidad : null;
        if ((capacidadVal == null || capacidadVal === '') && r.aula) {
          const aKey = (r.aula || '').toString().trim().toUpperCase();
          const found = aulaMap[aKey];
          if (found && found.capacidad != null) capacidadVal = found.capacidad;
        }

        return {
          id: r.id || null,
          codigo_asignatura: codigo || null,
          nombre_asignatura: nombre,
          anio: r.anio || null,
          periodo: r.periodo || null,
          cupos_calculados: r.cupos_calculados || r.cupos || null,
          aula: r.aula || null,
          capacidad: capacidadVal,
          cantidad_grupos: r.cantidad_grupos || r.grupos || null,
        };
      });
      const name = `estimacion_export_${new Date().toISOString().slice(0,19).replace(/[:T]/g,'_')}.xlsx`;
      await this.saveJsonAsXlsx(rows, name);
      this.statusMessage = 'Estimación de cupos exportada.';
    } catch (e) {
      console.error(e);
      this.statusMessage = 'Error exportando estimación de cupos.';
    } finally {
      this.loading = false;
    }
  }
}
