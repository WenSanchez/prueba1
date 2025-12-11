import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule, NgIf, NgForOf } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AsignaturasService } from '../../services/asignaturas-service';
import { DataLoaderService } from '../../services/data-loader.service';
import { firstValueFrom } from 'rxjs';
import { LoadingService } from '../../services/loading.service';
import { NgZone } from '@angular/core';

@Component({
    selector: 'app-asignaturas',
    standalone: true,
    imports: [CommonModule, NgIf, NgForOf, FormsModule],
    templateUrl: './asignaturas.html',
    styleUrls: ['./asignaturas.css'],
})
export class AsignaturasComponent implements OnInit {
    items: any[] = [];
    // keep a copy of the full items list for client-side search/filter
    itemsAll: any[] = [];
    loading = false;

    // single search field that accepts either código o nombre
    searchQuery = '';

    // file / preview state
    file?: File;
    previewVisible = false;
    preview: any = { header: [], rows: [] };
    parsedSheets: Array<any> = [];
    activeSheetIndex = 0;
    importedList: any[] = [];
    // records that will be inserted on confirm (computed from parsed preview)
    recordsToInsert: Array<{ codigo: string; nombre: string; creditos?: string; nivel?: string; prerequisito?: string; prerequisitos?: string; correquisito?: string; correquisitos?: string }> = [];
    // pagination
    pageSize = 10;
    // preview table pagination
    previewPage = 1;
    // main items table pagination
    itemsPage = 1;

    constructor(private svc: AsignaturasService, private cdr: ChangeDetectorRef, private loadingSvc: LoadingService, private ngZone: NgZone, private dataLoader: DataLoaderService) { }

    // state for ellipsis dropdowns (preview and items)
    previewEllipsisOpenIndex: number | null = null;
    previewEllipsisPages: number[] = [];

    itemsEllipsisOpenIndex: number | null = null;
    itemsEllipsisPages: number[] = [];

    /**
     * Return the first code found in a prerequisito/correquisito value.
     * Accepts string or array. Returns '-' when no code present.
     */
    getFirstCode(v: any): string {
        if (v === null || v === undefined) return '-';
        let s = '';
        if (Array.isArray(v)) s = v.join(', ');
        else s = String(v || '');
        s = s.trim();
        if (!s) return '-';
        // take the substring until the first comma
        const firstSeg = s.split(',')[0].trim();
        // return first token that looks like a code (alphanumeric, -, _, .) if any
        const m = firstSeg.match(/[A-Za-z0-9_\-\.]+/);
        return m ? m[0] : firstSeg;
    }

    /**
     * Return all detected codes from prerequisito/correquisito joined with ' - '.
     * Accepts string or array. Returns '-' when no code present.
     */
    getDisplayCodes(v: any): string {
        if (v === null || v === undefined) return '-';
        const tokens: string[] = [];
        if (Array.isArray(v)) {
            for (const it of v) {
                if (!it) continue;
                const parts = ('' + it).split(/[;,\s]+/).map(s => (s || '').trim()).filter(s => !!s);
                for (const p of parts) {
                    const m = p.match(/[A-Za-z0-9_\-\.]+/);
                    if (m) tokens.push(m[0]);
                }
            }
        } else {
            const s = ('' + v).trim();
            if (!s) return '-';
            const parts = s.split(/[;,\s]+/).map(s2 => (s2 || '').trim()).filter(s2 => !!s2);
            for (const p of parts) {
                const m = p.match(/[A-Za-z0-9_\-\.]+/);
                if (m) tokens.push(m[0]);
            }
        }
        // dedupe preserving order
        const uniq: string[] = [];
        for (const t of tokens) if (t && !uniq.includes(t)) uniq.push(t);
        if (uniq.length === 0) return '-';
        return uniq.join(' - ');
    }

    ngOnInit(): void {
        this.initFromCacheOrFallback();
    }

    private async initFromCacheOrFallback() {
        try {
            // wait for the DataLoader to complete prefetch (short timeout)
            try { await this.dataLoader.waitForLoaded(3000); } catch (e) { /* ignore timeout */ }
            const cached = this.svc.getCachedList();
            if (cached) {
                // populate from cache without triggering new HTTP request
                try {
                    const data = await firstValueFrom(cached);
                    this.itemsAll = data || [];
                    this.items = [...this.itemsAll];
                    return;
                } catch (e) {
                    console.warn('[Asignaturas] error reading cached list, falling back', e);
                }
            }
            // fallback to original fetch (may issue network request)
            await this.fetchAsignaturas();
        } catch (e) {
            console.error('[Asignaturas] initFromCacheOrFallback error', e);
            await this.fetchAsignaturas();
        }
    }

    // --- Pagination helpers ---
    get totalPreviewPages(): number {
        const total = Math.max(1, Math.ceil((this.recordsToInsert?.length || 0) / this.pageSize));
        return total;
    }

    get pagedRecordsToInsert() {
        const start = (this.previewPage - 1) * this.pageSize;
        const end = start + this.pageSize;
        return (this.recordsToInsert || []).slice(start, end);
    }

    setPreviewPage(n: number) {
        if (!n || n < 1) n = 1;
        if (n > this.totalPreviewPages) n = this.totalPreviewPages;
        this.previewPage = n;
    }

    get previewPageNumbers(): Array<number | string> {
        return this.getPageButtons(this.totalPreviewPages, this.previewPage);
    }

    // items table pagination
    get totalItemsPages(): number {
        const total = Math.max(1, Math.ceil((this.items?.length || 0) / this.pageSize));
        return total;
    }

    get pagedItems() {
        const start = (this.itemsPage - 1) * this.pageSize;
        const end = start + this.pageSize;
        return (this.items || []).slice(start, end);
    }

    setItemsPage(n: number) {
        if (!n || n < 1) n = 1;
        if (n > this.totalItemsPages) n = this.totalItemsPages;
        this.itemsPage = n;
    }

    get itemsPageNumbers(): Array<number | string> {
        return this.getPageButtons(this.totalItemsPages, this.itemsPage);
    }

    /**
     * Return an array of page tokens to render in the pagination control.
     * Tokens are either numbers (page indices) or the string '...' to indicate truncation.
     * Behavior:
     * - If total <= 7 => return 1..total
     * - If current <= 4 => return 1..5, '...', total
     * - If current >= total-3 => return 1, '...', total-4..total
     * - Otherwise => return 1, '...', current-1, current, current+1, '...', total
     */
    getPageButtons(total: number, current: number): Array<number | string> {
        const out: Array<number | string> = [];
        if (!total || total < 2) return total === 1 ? [1] : [];
        if (total <= 7) {
            for (let i = 1; i <= total; i++) out.push(i);
            return out;
        }
        if (current <= 4) {
            for (let i = 1; i <= 5; i++) out.push(i);
            out.push('...');
            out.push(total);
            return out;
        }
        if (current >= total - 3) {
            out.push(1);
            out.push('...');
            for (let i = total - 4; i <= total; i++) out.push(i);
            return out;
        }
        // middle
        out.push(1);
        out.push('...');
        out.push(current - 1);
        out.push(current);
        out.push(current + 1);
        out.push('...');
        out.push(total);
        return out;
    }

    /** Given a token array (numbers and '...') and an index where token==='...', return the numeric pages represented by that ellipsis. */
    getEllipsisRangeFromTokens(tokens: Array<number | string>, ellipsisIndex: number): number[] {
        // find previous numeric
        let leftNum: number | null = null;
        for (let i = ellipsisIndex - 1; i >= 0; i--) {
            if (typeof tokens[i] === 'number') { leftNum = tokens[i] as number; break; }
        }
        let rightNum: number | null = null;
        for (let i = ellipsisIndex + 1; i < tokens.length; i++) {
            if (typeof tokens[i] === 'number') { rightNum = tokens[i] as number; break; }
        }
        if (leftNum === null || rightNum === null) return [];
        const out: number[] = [];
        for (let p = leftNum + 1; p <= rightNum - 1; p++) out.push(p);
        return out;
    }

    togglePreviewEllipsis(index: number) {
        const tokens = this.previewPageNumbers;
        if (!tokens || tokens.length === 0) return;
        if (this.previewEllipsisOpenIndex === index) {
            this.previewEllipsisOpenIndex = null;
            this.previewEllipsisPages = [];
            return;
        }
        const pages = this.getEllipsisRangeFromTokens(tokens, index);
        this.previewEllipsisOpenIndex = index;
        this.previewEllipsisPages = pages;
    }

    closePreviewEllipsis() {
        this.previewEllipsisOpenIndex = null;
        this.previewEllipsisPages = [];
    }

    toggleItemsEllipsis(index: number) {
        const tokens = this.itemsPageNumbers;
        if (!tokens || tokens.length === 0) return;
        if (this.itemsEllipsisOpenIndex === index) {
            this.itemsEllipsisOpenIndex = null;
            this.itemsEllipsisPages = [];
            return;
        }
        const pages = this.getEllipsisRangeFromTokens(tokens, index);
        this.itemsEllipsisOpenIndex = index;
        this.itemsEllipsisPages = pages;
    }

    closeItemsEllipsis() {
        this.itemsEllipsisOpenIndex = null;
        this.itemsEllipsisPages = [];
    }


    async fetchAsignaturas() {
        console.log('[Asignaturas] Fetching asignaturas...');
        try {
            this.loading = true;
            if (this.loadingSvc) this.loadingSvc.show();
            const data = await firstValueFrom(this.svc.list());
            this.itemsAll = data || [];
            this.items = [...this.itemsAll];
        } catch (e) {
            console.error('Error cargando asignaturas', e);
            alert('Error cargando asignaturas');
        } finally {
            this.loading = false;
            if (this.loadingSvc) this.loadingSvc.hide();
        }
    }

    // After importing, apply prerequisito information from the imported records
    applyImportedPrerequisitos(imported: Array<any> | undefined) {
        if (!imported || !Array.isArray(imported) || imported.length === 0) return;
        const map = new Map<string, any>();
        for (const r of imported) {
            const key = (r.codigo || r.code || r.id || '').toString().trim();
            if (!key) continue;
            map.set(key, r);
        }
        if (map.size === 0) return;
        // update current items and itemsAll
        const applyTo = (it: any) => {
            const key = (it.codigo || it.id || '').toString().trim();
            if (!key) return;
            const rec = map.get(key);
            if (!rec) return;
            if (rec.prerequisito) it.prerequisito = rec.prerequisito;
            if (rec.prerequisitos) it.prerequisitos = Array.isArray(rec.prerequisitos) ? rec.prerequisitos : rec.prerequisitos;
            if (rec.correquisito) it.correquisito = rec.correquisito;
            if (rec.correquisitos) it.correquisitos = Array.isArray(rec.correquisitos) ? rec.correquisitos : rec.correquisitos;
            // normalize prerequisito string
            if (!it.prerequisito && it.prerequisitos) it.prerequisito = it.prerequisitos.join ? it.prerequisitos.join(', ') : String(it.prerequisitos);
            if (!it.correquisito && it.correquisitos) it.correquisito = it.correquisitos.join ? it.correquisitos.join(', ') : String(it.correquisitos);
        };
        this.items = this.items.map(it => { applyTo(it); return it; });
        this.itemsAll = this.itemsAll.map(it => { applyTo(it); return it; });
    }

    onSubmit() {
        // perform client-side search/filter on already loaded items
        const q = (this.searchQuery || '').toString().trim().toLowerCase();

        // if no query provided, reset to full list
        if (!q) {
            this.items = [...this.itemsAll];
            return;
        }

        this.items = this.itemsAll.filter(it => {
            const codigo = ((it.codigo || it.id || '') + '').toString().toLowerCase();
            const nombre = ((it.nombre || it.nombre_asignatura || '') + '').toString().toLowerCase();
            // Match if query is substring of either codigo or nombre
            return (codigo && codigo.includes(q)) || (nombre && nombre.includes(q));
        });
    }

    onFileChange(ev: any) {
        const f = ev?.target?.files?.[0];
        if (!f) return;
        this.file = f;
        console.log('File selected:', this.file);
    }
    


    async onPreview() {
        console.log('Previewing file', this.file);
        if (!this.file) { alert('Selecciona un archivo primero'); return; }

        // try client-side parse with xlsx library
        try {
            console.log('Attempting client-side XLSX parse for preview');
            const XLSX: any = await import('xlsx');
            const data = await this.file.arrayBuffer();
            const wb = XLSX.read(data, { type: 'array' });
            console.log('XLSX workbook parsed', wb);
            const sheets = wb.SheetNames.map((name: string) => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1 }) }));
            console.log('Parsed sheets:', sheets);
            // ... después de haber parseado y llenado this.parsedSheets, this.preview, etc.
            this.ngZone.run(() => {
                this.parsedSheets = sheets;
                this.activeSheetIndex = 0;
                const first = sheets[0];
                this.preview = { header: first?.rows?.[0] || [], rows: first?.rows?.slice(1) || [] };
                this.recordsToInsert = this.computeRecordsFromPreview(this.preview);
                this.previewPage = 1;
                this.previewVisible = true;
            });

            // force Angular to update the view immediately
            this.cdr.detectChanges();

            console.log('Computed records to insert:', this.recordsToInsert);


        } catch (e) {
            console.warn('Client-side XLSX preview failed, falling back to server preview', e);
            // Fallback: call server preview endpoint
            try {
                const res: any = await firstValueFrom(this.svc.importPreview(this.file));
                if (!res.success) { alert('Error en preview: ' + (res.message || '')); return; }
                this.preview = res;
                this.previewVisible = true;
            } catch (err) { console.error(err); alert('Error en preview'); }
        }

    }

    computeRecordsFromPreview(preview: any) {
        const rows = (preview?.rows || []) as any[][];
        // attempt to detect header and map columns
        const headerIndex = 0; // preview.rows already slices header off; header is in preview.header
        const headerRow: string[] = (preview?.header || []).map((h: any) => ('' + (h || '')).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
        const findIdx = (keys: string[]) => {
            for (let i = 0; i < headerRow.length; i++) {
                const h = headerRow[i];
                if (!h) continue;
                for (const k of keys) if (h.includes(k)) return i;
            }
            return -1;
        };

        const idxCodigo = findIdx(['codigo', 'cod']);
        const idxNombre = findIdx(['asignatura', 'nombre', 'materia']);
        const idxCred = findIdx(['credit', 'crédit', 'cr']);
        const idxNivel = findIdx(['nivel']);

        const records: Array<any> = [];
        let consecutiveEmpty = 0;
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i] || [];
            if (row.length == 2) {
                continue;
            }
            const isEmptyRow = !row || row.every((c: any) => c === undefined || ('' + c).trim() === '');
            if (row.length === 0 || isEmptyRow) {
                consecutiveEmpty++;
                if (consecutiveEmpty > 10) {
                    break;
                }
                continue;
            }
            consecutiveEmpty = 0;
            const first = ('' + (row[0] || '')).trim();

            // If this row is a PREREQUISITOS or CORREQUISITOS row, attach its codes to the previous record
            if (/^\s*(prerequisito?s?|correquisito?s?)\s*$/i.test(first) || /(prerequisito|correquisito)/i.test(first)) {
                // extract possible codes from the rest of the row
                // prefer idxCodigo if detected, otherwise try common columns
                const codes: string[] = [];
                codes.push('' + (row[1] || ''));
                // keep only unique sanitized codes
                const uniqCodes: string[] = [];
                for (const c of codes) if (c && !uniqCodes.includes(c)) uniqCodes.push(c);

                if (uniqCodes.length > 0 && records.length > 0) {
                    const prev = records[records.length - 1];
                    const isCorre = /correquisito/i.test(first);
                    if (isCorre) {
                        if (!prev.correquisitos) prev.correquisitos = [];
                        for (const c of uniqCodes) if (!prev.correquisitos.includes(c)) prev.correquisitos.push(c);
                        prev.correquisito = (prev.correquisitos || []).join(', ');
                    } else {
                        // initialize prerequisitos as array if needed
                        if (!prev.prerequisitos) prev.prerequisitos = [];
                        for (const c of uniqCodes) if (!prev.prerequisitos.includes(c)) prev.prerequisitos.push(c);
                        // also keep a display-friendly string consisting only of codes
                        prev.prerequisito = (prev.prerequisitos || []).join(', ');
                    }
                }
                // skip adding this row as a standalone asignatura
                continue;
            }

            // parse normal asignatura row using detected indices with fallbacks
            const codigo = idxCodigo !== -1 ? ('' + (row[idxCodigo] || '')).trim() : ('' + (row[1] || row[0] || '')).trim();
            const nombre = idxNombre !== -1 ? ('' + (row[idxNombre] || '')).trim() : ('' + (row[2] || row[1] || '')).trim();
            const creditos = idxCred !== -1 ? ('' + (row[idxCred] || '')).trim() : ('' + (row[6] || '')).trim();
            const nivel = idxNivel !== -1 ? ('' + (row[idxNivel] || '')).trim() : ('' + (row[4] || '')).trim();
            const prerequisito = null;
            const correquisito = null;

            if (/^\s*codigo\s*$/i.test(codigo) || /^\s*asignatura\s*$/i.test(nombre)) continue;
            if (!codigo || !nombre) continue;
            records.push({ codigo, nombre, creditos, nivel, prerequisito, correquisito });
        }
        return records;
    }

    cancelPreview() {
        this.previewVisible = false;
        this.recordsToInsert = [];
        this.file = undefined;
        this.parsedSheets = [];
        const input = document.getElementById('filecsv') as HTMLInputElement;
        if (input) input.value = '';   // 🔥 esto es lo que soluciona todo
    }


    selectSheet(i: number) {
        this.activeSheetIndex = i;
        const sheet = this.parsedSheets[i];
        this.preview = { header: sheet?.rows[0] || [], rows: sheet?.rows.slice(1) || [] };
        // Recompute which records would be inserted for the newly selected sheet
        this.recordsToInsert = this.computeRecordsFromPreview(this.preview);
    }

    async onConfirmImport() {
        if (!this.file) { alert('Selecciona un archivo CSV o XLSX'); return; }
        if (!confirm('Confirmar importación?')) return;

        // If we have a client-side parsed preview, build the records array from the active sheet,
        // remove duplicates, and send as bulk to createAsignaturas endpoint.
        if (this.parsedSheets && this.parsedSheets.length > 0) {
            try {
                // collect records from all parsed sheets
                const records: Array<any> = [];
                for (const sheet of this.parsedSheets) {
                    const preview = { header: sheet?.rows[0] || [], rows: sheet?.rows?.slice(1) || [] };
                    const recs = this.computeRecordsFromPreview(preview);
                    if (Array.isArray(recs) && recs.length) records.push(...recs);
                }

                // remove duplicates by codigo (keep first occurrence)
                const seen = new Set<string>();
                const uniqueRecords = records.filter(r => {
                    const key = (r.codigo || '').toString().trim();
                    if (!key) return false;
                    if (seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                console.log('Unique records to insert', uniqueRecords);

                if (uniqueRecords.length === 0) { alert('No se detectaron registros válidos para insertar.'); return; }

                // prepare payload: ensure prerequisitos is an array of codes (only codes sent)
                const payloadRecords = uniqueRecords.map(r => {
                    const prs: string[] = [];
                    if (Array.isArray(r.prerequisitos)) {
                        for (const p of r.prerequisitos) if (p) prs.push(('' + p).trim());
                    } else if (r.prerequisito) {
                        const parts = ('' + r.prerequisito).split(/[;,\s]+/).map((s: string) => s.trim()).filter((s: string) => s);
                        prs.push(...parts);
                    }
                    const cors: string[] = [];
                    if (Array.isArray(r.correquisitos)) {
                        for (const c of r.correquisitos) if (c) cors.push(('' + c).trim());
                    } else if (r.correquisito) {
                        const parts = ('' + r.correquisito).split(/[;,\s]+/).map((s: string) => s.trim()).filter((s: string) => s);
                        cors.push(...parts);
                    }
                    // send only a single code string as 'prerequisito' (first found) per request
                    //const prereqCode = prs.length > 0 ? prs[0] : '';
                    //const correqCode = cors.length > 0 ? cors[0] : '';
                    return { codigo: r.codigo, nombre: r.nombre, creditos: r.creditos, nivel: r.nivel, prerequisito: r.prerequisito, correquisito: r.correquisito };
                });

                // send bulk create
                const res: any = await firstValueFrom(this.svc.createBulk(payloadRecords));
                if (res.error?.message === 'Error: código duplicado') {
                    alert('Error: código duplicado'); return;
                }
                if (!(res.message === 'Asignaturas creadas exitosamente')) { alert('Error importando: ' + (res?.message || 'Respuesta inesperada del servidor')); return; }
                this.importedList = res.inserted || uniqueRecords;
                alert('Importación completada. Filas insertadas: ' + this.importedList.length);
                this.previewVisible = false;
                this.file = undefined;
                this.parsedSheets = [];
                await this.fetchAsignaturas();
                // apply prerequisitos from the imported list to the freshly fetched items for immediate visibility
                this.applyImportedPrerequisitos(this.importedList);
                return;
            } catch (e: any) {
                if (e.error.message.includes('código duplicado')) {
                    alert('Error: código duplicado'); return;
                }
                alert('Error al procesar importación en cliente, intentando en servidor');
                // fallthrough to fallback below
            }
        }
    }
}
