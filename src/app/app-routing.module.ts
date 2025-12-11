import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { LoginComponent } from './modules/login/login.component';
import { DashboardComponent } from './modules/dashboard/dashboard-component';
import { AuthGuard } from './guards/auth-guard';
import { AcercaDeComponent } from './modules/acerca/acerca-component';


export const routes: Routes = [
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },
  { path: 'dashboard', component: DashboardComponent, canActivate: [AuthGuard] },
   { path: 'acerca', component: AcercaDeComponent },
   {
    path: 'historial-cambios',
    loadComponent: () => import('./modules/historial-cambios/historial-cambios-component').then(m => m.HistorialCambiosComponent)
  },
  { path: 'forgot-password', loadComponent: () => import('./modules/login/forgot-password-component').then(m => m.ForgotPasswordComponent) },
  { path: '**', redirectTo: '/login' }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
