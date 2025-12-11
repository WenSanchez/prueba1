import { Component, OnInit, ViewChild } from '@angular/core';
import { CommonModule, NgIf } from '@angular/common';
import { AuthService } from '../../services/auth-service';
import { DataLoaderService } from '../../services/data-loader.service';
import { AsignaturasComponent } from '../asignaturas/asignaturas-component';
import { HistoricoComponent } from '../historico/historico-component';
import { EstimacionComponent } from '../estimacion/estimacion-component';
import { UsuariosComponent } from '../usuarios/usuarios-component';
import { AulasComponent } from '../aulas/aulas-component';
import { RegistroAcademicoComponent } from '../registro_academico/registro-academico-component';
import { HistorialCambiosComponent } from '../historial-cambios/historial-cambios-component';
import { AcercaDeComponent } from '../acerca/acerca-component';


@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, NgIf, AsignaturasComponent, UsuariosComponent, AulasComponent, HistoricoComponent, EstimacionComponent, RegistroAcademicoComponent, HistorialCambiosComponent,AcercaDeComponent],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.css']
})
export class DashboardComponent implements OnInit {
  userName: string = '';
  userRole: string = '';
  currentModule: string = 'inicio';
  isAdmin: any;

  @ViewChild(HistorialCambiosComponent) historialComponent?: HistorialCambiosComponent;

  constructor(private authService: AuthService, private dataLoader: DataLoaderService) { }

  ngOnInit(): void {
    const user = this.authService.getUser();
    if (user) {
      this.userName = user.nombre;
      this.userRole = user.rol;
      this.isAdmin = (this.userRole || '').toString().toLowerCase() === 'admin';
    }

    // Bloquear navegación hacia atrás completamente
    history.pushState(null, '', location.href);
    
    window.addEventListener('popstate', () => {
      history.pushState(null, '', location.href);
      
      // Si está en un módulo, volver a inicio
      if (this.currentModule !== 'inicio') {
        this.currentModule = 'inicio';
      }
    });

    // start sequential prefetch of core data (shows global overlay)
    // this will avoid many concurrent fetches from child components
    setTimeout(() => {
      this.dataLoader.loadAllSequentially().catch(err => console.error('DataLoader error', err));
    }, 50);
  }

  loadModule(moduleName: string) {
    console.log('Cargando módulo:', moduleName);
    if (moduleName === 'usuarios' && !this.isAdmin) {
      alert('Acceso denegado: requiere rol de administrador');
      return;
    }
    this.currentModule = moduleName;
    
    // Si carga el módulo de historial, recargar los datos
    if (moduleName === 'historial') {
      setTimeout(() => {
        this.historialComponent?.fetchHistorial();
      }, 100);
    }
  }

  logout() {
    this.authService.logout();
    window.location.reload();
  }

  imgError(event: Event) {
    const el = event.target as HTMLImageElement;
    if (el) {
      el.onerror = null;
      el.src = '/assets/img/placeholder.svg';
    }
  }
}