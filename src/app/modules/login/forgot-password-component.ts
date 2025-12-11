import { Component, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './forgot-password.html',
  styleUrls: ['./forgot-password.css']
})
export class ForgotPasswordComponent {
  step: 'email' | 'verify' | 'new' | 'done' = 'email';
  correo: string = '';
  codigoVerificacion: string = '';
  newPassword: string = '';
  confirmPassword: string = '';
  loading = false;
  message = '';

  constructor(private http: HttpClient, private cd: ChangeDetectorRef) {}

  private apiUrl(path: string) {
    return environment.apiUrl ? `${environment.apiUrl}${path}` : path;
  }

  async requestReset() {
    if (!this.correo) { 
      alert('Ingrese el correo'); 
      return; 
    }
    
    this.loading = true; 
    this.message = '';
    
    try {
      const url = this.apiUrl('/createVerificacion');
      const res: any = await firstValueFrom(
        this.http.post(url, { Correo: this.correo }, { 
          headers: { 'Content-Type': 'application/json' } 
        })
      );
      
      console.log('Respuesta del servidor:', res);
      this.message = res.message || 'Código enviado a tu correo';
      this.step = 'verify';
      
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      }
    } catch (err: any) {
      console.error(err);
      alert(err?.error?.message || 'Error solicitando código');
    } finally { 
      this.loading = false; 
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      } 
    }
  }

  async verifyCode() {
    if (!this.correo || !this.codigoVerificacion) { 
      alert('Ingrese correo y código'); 
      return; 
    }
    
    this.loading = true; 
    this.message = '';
    
    try {
      const url = this.apiUrl('/verificarCodigo');
      const res: any = await firstValueFrom(
        this.http.post(url, { 
          Correo: this.correo, 
          Codigo_verificacion: this.codigoVerificacion 
        })
      );
      
      console.log('Respuesta del servidor:', res);
      this.message = res.message || 'Código válido';
      this.step = 'new';
      
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      }
    } catch (err: any) {
      console.error(err);
      alert(err?.error?.message || 'Código inválido o expirado');
    } finally { 
      this.loading = false; 
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      } 
    }
  }

  async resetPassword() {
    if (!this.newPassword || !this.confirmPassword) { 
      alert('Complete las contraseñas'); 
      return; 
    }
    
    if (this.newPassword !== this.confirmPassword) { 
      alert('Las contraseñas no coinciden'); 
      return; 
    }

    if (this.newPassword.length < 6) {
      alert('La contraseña debe tener al menos 6 caracteres');
      return;
    }
    
    this.loading = true; 
    this.message = '';
    
    try {
      const url = this.apiUrl('/api/updateUser');
      const res: any = await firstValueFrom(
        this.http.put(url, { 
          CORREO: this.correo, 
          CONTRASENA: this.newPassword 
        })
      );
      
      console.log('Respuesta del servidor:', res);
      this.message = res.message || 'Contraseña actualizada correctamente';
      this.step = 'done';
      
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      }
    } catch (err: any) {
      console.error(err);
      alert(err?.error?.message || 'Error actualizando contraseña');
    } finally { 
      this.loading = false; 
      try { 
        this.cd.detectChanges(); 
      } catch (e) { 
        /* noop */ 
      } 
    }
    
  }
  goBack() {
  window.history.back();
}

}