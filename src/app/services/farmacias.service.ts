// farmacias.service.ts — soporta directorio completo Y guardias de HOY
import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { map, catchError, tap } from 'rxjs/operators';
import { Farmacia, FarmaciasGeoJSON, TipoGuardia } from '../models/farmacia.model';
import { environment } from '../../environments/environment';

// ── Tipos para la respuesta del endpoint de guardias ────────────────────────
export interface FarmaciaGuardia {
  nombre:    string;
  direccion: string;
  municipio: string;
  telefono:  string;
  provincia: string;  // 'GIPUZKOA' | 'ARABA' | 'BIZKAIA'
  horario?:  string;
}

export interface RespuestaGuardias {
  tipo:      string;
  fecha:     string;
  total:     number;
  gipuzkoa:  FarmaciaGuardia[];
  alava:     FarmaciaGuardia[];
  bizkaia:   FarmaciaGuardia[];
  errores:   string[];
  /** Turnos de noche que empezaron ayer */
  nocheAyer?: FarmaciaGuardia[];
  /** Últimos datos buenos de las provincias que hoy han fallado */
  anteriores?: Partial<Record<'gipuzkoa' | 'alava' | 'bizkaia', {
    fecha: string;
    farmacias: FarmaciaGuardia[];
  }>>;
}

@Injectable({ providedIn: 'root' })
export class FarmaciasService {

  // Directorio completo (OpenData Euskadi)
  private readonly GEOJSON_URL   = environment.apiUrl;
  private readonly LOCAL_FALLBACK = 'assets/data/farmaziak.geojson';

  // Guardias de HOY (scrapers colegios)
  private readonly GUARDIA_URL   = (environment as any).guardiaUrl
    ?? 'http://localhost:3000/api/farmacias-guardia';

  // ─────────────────────────────────────────────────────────────────────
  private farmaciasSubject = new BehaviorSubject<Farmacia[]>([]);
  public  farmacias$       = this.farmaciasSubject.asObservable();

  private guardiasSubject  = new BehaviorSubject<RespuestaGuardias | null>(null);
  public  guardias$        = this.guardiasSubject.asObservable();

  private cargandoSubject  = new BehaviorSubject<boolean>(false);
  public  cargando$        = this.cargandoSubject.asObservable();

  constructor(private http: HttpClient) {}

  // ── Directorio completo ───────────────────────────────────────────────────
  cargarFarmacias(): Observable<Farmacia[]> {
    this.cargandoSubject.next(true);
    console.log('🔍 Cargando directorio desde:', this.GEOJSON_URL);

    return this.http.get<FarmaciasGeoJSON>(this.GEOJSON_URL).pipe(
      map(geojson  => this.procesarGeoJSON(geojson)),
      tap(farmacias => {
        console.log(`✅ ${farmacias.length} farmacias cargadas`);
        this.farmaciasSubject.next(farmacias);
        this.cargandoSubject.next(false);
      }),
      catchError(err => {
        console.warn('⚠️ Servidor no disponible, usando archivo local:', err.message);
        return this.http.get<FarmaciasGeoJSON>(this.LOCAL_FALLBACK).pipe(
          map(geojson  => this.procesarGeoJSON(geojson)),
          tap(farmacias => {
            console.log(`✅ ${farmacias.length} farmacias cargadas (local)`);
            this.farmaciasSubject.next(farmacias);
            this.cargandoSubject.next(false);
          }),
          catchError(localErr => {
            console.error('❌ Error archivo local:', localErr.message);
            this.cargandoSubject.next(false);
            return of([]);
          })
        );
      })
    );
  }

  // ── Guardias de HOY ───────────────────────────────────────────────────────
  /**
   * @param provincia  Opcional: 'GIPUZKOA' | 'ARABA' | 'BIZKAIA'
   */
  cargarGuardias(provincia?: string): Observable<RespuestaGuardias> {
    const url = provincia
      ? `${this.GUARDIA_URL}?provincia=${provincia}`
      : this.GUARDIA_URL;

    console.log('🔍 Cargando guardias desde:', url);

    return this.http.get<RespuestaGuardias>(url).pipe(
      tap(datos => {
        console.log(`✅ Guardias recibidas — total: ${datos.total}, fecha: ${datos.fecha}`);
        this.guardiasSubject.next(datos);
      }),
      catchError(err => {
        console.error('❌ Error cargando guardias:', err.message);
        // Devolver objeto vacío para no romper la UI
        const vacio: RespuestaGuardias = {
          tipo: 'farmacias-guardia',
          fecha: new Date().toISOString(),
          total: 0,
          gipuzkoa: [],
          alava: [],
          bizkaia: [],
          errores: [err.message]
        };
        this.guardiasSubject.next(vacio);
        return of(vacio);
      })
    );
  }

  /** Fuerza un nuevo scraping en el servidor (dispara y olvida) */
  refrescarGuardias(): void {
    const url = this.GUARDIA_URL.replace('/api/farmacias-guardia', '') +
                '/api/farmacias-guardia/refresh';
    this.http.post(url, {}).subscribe({
      next: () => console.log('🔄 Refresco de guardias solicitado'),
      error: e  => console.warn('⚠️ No se pudo solicitar refresco:', e.message)
    });
  }

  // ── Helpers de filtrado ───────────────────────────────────────────────────
  getProvincias(): string[] {
    return Array.from(
      new Set(this.farmaciasSubject.value.map(f => f.properties.territory ?? ''))
    ).filter(Boolean).sort();
  }

  getMunicipios(provincia?: string): string[] {
    const farmacias = provincia
      ? this.farmaciasSubject.value.filter(f => f.properties.territory === provincia)
      : this.farmaciasSubject.value;

    return Array.from(
      new Set(farmacias.map(f => f.properties.municipality ?? ''))
    ).filter(Boolean).sort();
  }

  filtrarFarmacias(
    provincia?: string,
    municipio?: string,
    tiposGuardia?: TipoGuardia[]
  ): Farmacia[] {
    let farmacias = this.farmaciasSubject.value;

    if (provincia)    farmacias = farmacias.filter(f => f.properties.territory  === provincia);
    if (municipio)    farmacias = farmacias.filter(f => f.properties.municipality === municipio);

    if (tiposGuardia?.length) {
      farmacias = farmacias.filter(f =>
        tiposGuardia.some(tipo => {
          switch (tipo) {
            case TipoGuardia.DIURNA:       return f.properties.guardiaDiurna;
            case TipoGuardia.NOCTURNA:     return f.properties.guardiaNocturna;
            case TipoGuardia.VEINTICUATRO: return f.properties.guardia24h;
            case TipoGuardia.LABORABLES:   return f.properties.guardiaLaborables;
            case TipoGuardia.FESTIVOS:     return f.properties.guardiaFestivos;
            default:                       return false;
          }
        })
      );
    }

    return farmacias;
  }

  // ── Procesado interno del GeoJSON ─────────────────────────────────────────
  private procesarGeoJSON(geojson: FarmaciasGeoJSON): Farmacia[] {
    if (!geojson?.features) return [];

    return geojson.features.map((feature, index) => {
      const [longitude, latitude] = feature.geometry?.coordinates ?? [0, 0];
      const p = feature.properties as any;

      const municipality = p.municipality ?? p.municipio ?? '';
      const territory    = p.territory    ?? p.territorio ?? p.provincia ?? '';
      const documentName =
        p.documentName ?? p.documentname ??
        p.titular1 ?? p.titular ?? p.nombre ?? p.name ??
        `Farmacia ${municipality}`.trim() ?? 'Farmacia';
      const address  = p.address  ?? p.direccion ?? '';
      const phone    = p.phone    ?? p.telefono  ?? '';
      const postalCode = p.postalCode ?? p.postalcode ?? p.cp ?? '';
      const turnoLower = (p.turno ?? p.guardiaInfo ?? '').toLowerCase();

      if (index % 100 === 0 && index > 0) {
        console.log(`   ⚙️  ${index}/${geojson.features.length} procesadas...`);
      }

      return {
        ...feature,
        properties: {
          ...p,
          documentName,
          territory,
          municipality,
          address,
          phone,
          postalCode,
          longitude,
          latitude,
          guardiaDiurna:     this.esGuardiaDiurna(turnoLower),
          guardiaNocturna:   this.esGuardiaNocturna(turnoLower),
          guardia24h:        this.esGuardia24h(turnoLower),
          guardiaLaborables: this.esGuardiaLaborables(turnoLower),
          guardiaFestivos:   this.esGuardiaFestivos(turnoLower)
        }
      };
    });
  }

  private esGuardiaDiurna(t: string)     { return t.includes('diurna') || t.includes('eguneko') || (t.includes('8') && t.includes('22')); }
  private esGuardiaNocturna(t: string)   { return t.includes('nocturna') || t.includes('gaueko') || (t.includes('22') && t.includes('8')); }
  private esGuardia24h(t: string)        { return t.includes('24') || t.includes('continua') || t.includes('etengabea'); }
  private esGuardiaLaborables(t: string) { return t.includes('laborable') || t.includes('lunes') || t.includes('astelehen'); }
  private esGuardiaFestivos(t: string)   { return t.includes('festivo') || t.includes('domingo') || t.includes('jaiegun'); }
}
