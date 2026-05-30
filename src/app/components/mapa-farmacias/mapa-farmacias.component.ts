// mapa-farmacias.component.ts
import { Component, OnInit, AfterViewInit } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';

import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import Style from 'ol/style/Style';
import Icon from 'ol/style/Icon';
import { fromLonLat, transformExtent } from 'ol/proj';

import { FarmaciasService, RespuestaGuardias, FarmaciaGuardia } from '../../services/farmacias.service';
import { Farmacia, TipoGuardia } from '../../models/farmacia.model';

interface TipoGuardiaOption {
  value: TipoGuardia;
  label: string;
  labelEU: string;
  color: string;
}

// Vista activa: directorio completo o guardias de hoy
type VistaActiva = 'directorio' | 'guardias';

@Component({
  selector: 'app-mapa-farmacias',
  templateUrl: './mapa-farmacias.component.html',
  styleUrls: ['./mapa-farmacias.component.scss']
})
export class MapaFarmaciasComponent implements OnInit, AfterViewInit {

  // ── Mapa ────────────────────────────────────────────────────────────
  map!: Map;
  pinsLayer!: VectorLayer<any>;

  // ── Vista activa ────────────────────────────────────────────────────
  vistaActiva: VistaActiva = 'directorio';

  // ── Datos: directorio ───────────────────────────────────────────────
  todasFarmacias: Farmacia[]      = [];
  farmaciasMostradas: Farmacia[]  = [];

  // ── Datos: guardias ─────────────────────────────────────────────────
  guardias: RespuestaGuardias | null = null;
  guardiasProvinciaSel = '';          // '' = todas
  guardiasMunicipioFiltro = '';       // municipio heredado del directorio

  // ── Filtros directorio ──────────────────────────────────────────────
  provincias:             string[] = [];
  municipios:             string[] = [];
  municipioEnabled                 = false;
  provinciaSeleccionada            = '';
  municipioSeleccionado            = '';
  tiposGuardiaSeleccionados: TipoGuardia[] = [];

  tiposGuardia: TipoGuardiaOption[] = [
    { value: TipoGuardia.DIURNA,       label: 'Guardia Diurna (8:00-22:00)',   labelEU: 'Eguneko Zaintza (8:00-22:00)',  color: '#FFA500' },
    { value: TipoGuardia.NOCTURNA,     label: 'Guardia Nocturna (22:00-8:00)', labelEU: 'Gaueko Zaintza (22:00-8:00)',   color: '#4169E1' },
    { value: TipoGuardia.VEINTICUATRO, label: 'Guardia 24 horas',              labelEU: '24 orduko Zaintza',             color: '#DC143C' },
    { value: TipoGuardia.LABORABLES,   label: 'Días Laborables',               labelEU: 'Lanegunak',                     color: '#32CD32' },
    { value: TipoGuardia.FESTIVOS,     label: 'Días Festivos',                 labelEU: 'Jaiegun eta Iganderak',         color: '#9370DB' }
  ];

  // ── UI ───────────────────────────────────────────────────────────────
  currentLang: 'es' | 'eu' = 'es';
  cargando       = false;
  cargandoGuardias = false;
  popupVisible   = false;
  farmaciaSeleccionada: Farmacia | null = null;
  guardiaSeleccionada: FarmaciaGuardia | null = null;
  popupPosition  = { x: 0, y: 0 };

  tooltipVisible = false;
  tooltipContent = '';
  tooltipX       = 0;
  tooltipY       = 0;

  euskadiExtent = transformExtent([-3.4, 42.57, -1.5, 43.45], 'EPSG:4326', 'EPSG:3857');

  constructor(
    private farmaciasService: FarmaciasService,
    private snackBar: MatSnackBar,
    private translate: TranslateService
  ) {
    this.translate.setDefaultLang('es');
    const bl = this.translate.getBrowserLang();
    this.currentLang = bl?.match(/es|eu/) ? (bl as 'es' | 'eu') : 'es';
    this.translate.use(this.currentLang);
  }

  ngOnInit(): void {
    this.cargarDatos();
  }

  ngAfterViewInit(): void {
    this.inicializarMapa();
  }

  // ── Carga directorio ─────────────────────────────────────────────────
  cargarDatos(): void {
    this.cargando = true;
    this.farmaciasService.cargarFarmacias().subscribe({
      next: (farmacias: Farmacia[]) => {
        this.todasFarmacias    = farmacias;
        this.farmaciasMostradas = farmacias;
        this.provincias        = this.farmaciasService.getProvincias();
        this.cargando          = false;
        if (this.map) this.mostrarDirectorioEnMapa(farmacias);
        this.snackBar.open(`${farmacias.length} farmacias cargadas`, 'OK', { duration: 3000 });
      },
      error: (error: unknown) => {
        this.cargando = false;
        console.error('Error cargando farmacias:', error);
        this.snackBar.open('Error al cargar las farmacias', 'OK', { duration: 5000 });
      }
    });
  }

  // ── Carga guardias HOY ───────────────────────────────────────────────
  cargarGuardias(): void {
    this.cargandoGuardias = true;
    const provincia = this.guardiasProvinciaSel || undefined;

    this.farmaciasService.cargarGuardias(provincia).subscribe({
      next: (datos: RespuestaGuardias) => {
        this.guardias         = datos;
        this.cargandoGuardias = false;

        if (datos.total === 0) {
          this.snackBar.open(
            'Sin datos de guardia aún. El servidor está scrapeando, prueba en 2 min.',
            'OK', { duration: 6000 }
          );
        } else {
          this.snackBar.open(`${datos.total} farmacias de guardia cargadas`, 'OK', { duration: 3000 });
          this.mostrarGuardiasEnMapa();
        }
      },
      error: (error: unknown) => {
        this.cargandoGuardias = false;
        console.error('Error cargando guardias:', error);
        this.snackBar.open('Error al cargar guardias. ¿Está el servidor arrancado?', 'OK', { duration: 5000 });
      }
    });
  }

  // ── Cambio de vista ──────────────────────────────────────────────────
  cambiarVista(vista: VistaActiva): void {
    this.vistaActiva = vista;
    this.cerrarPopup();

    if (vista === 'guardias') {
      // Arrastrar filtros del directorio → guardias
      if (this.provinciaSeleccionada) {
        const prov = this.provinciaSeleccionada.toUpperCase();
        if (prov.includes('GIPUZKOA'))                                       this.guardiasProvinciaSel = 'GIPUZKOA';
        else if (prov.includes('ARABA') || prov.includes('ALAVA') || prov.includes('ÁLAVA')) this.guardiasProvinciaSel = 'ARABA';
        else if (prov.includes('BIZKAIA'))                                   this.guardiasProvinciaSel = 'BIZKAIA';
      }
      this.guardiasMunicipioFiltro = this.municipioSeleccionado || '';

      if (!this.guardias) {
        this.cargarGuardias();
      } else {
        this.mostrarGuardiasEnMapa();
      }
    } else {
      // Al volver al directorio, limpiar filtros de tipo guardia
      this.tiposGuardiaSeleccionados = [];
      this.farmaciasMostradas = this.farmaciasService.filtrarFarmacias(
        this.provinciaSeleccionada || undefined,
        this.municipioSeleccionado || undefined,
        undefined
      );
      this.mostrarDirectorioEnMapa(this.farmaciasMostradas);
    }
  }

  // ── Mapa ─────────────────────────────────────────────────────────────
  inicializarMapa(): void {
    this.map = new Map({
      target: 'map',
      layers: [new TileLayer({ source: new OSM() })],
      view: new View({ center: [0, 0], zoom: 2 })
    });

    this.map.getView().fit(this.euskadiExtent, { duration: 100, padding: [30,30,30,30], maxZoom: 9 });

    this.map.on('singleclick', (evt) => {
      const feature = this.map.forEachFeatureAtPixel(evt.pixel, (f) => f as any);
      if (feature) {
        const props = feature.getProperties();
        if (props.farmacia)  this.onSelectFarmacia(props.farmacia, evt.pixel);
        if (props.guardia)   this.onSelectGuardia(props.guardia,   evt.pixel);
      } else {
        this.cerrarPopup();
      }
    });

    this.map.on('pointermove', (evt) => {
      const pixel  = this.map.getEventPixel(evt.originalEvent);
      const feature = this.map.forEachFeatureAtPixel(pixel, (f) => f as any);

      if (feature) {
        const props = feature.getProperties();
        const nombre = props.farmacia
          ? this.getNombreFarmacia(props.farmacia)
          : (props.guardia as FarmaciaGuardia)?.nombre ?? '';
        const municipio = props.farmacia
          ? (props.farmacia as Farmacia).properties.municipality
          : (props.guardia as FarmaciaGuardia)?.municipio ?? '';

        this.tooltipVisible = true;
        this.tooltipContent = `<strong>${nombre}</strong><br>${municipio}`;
        const me = evt.originalEvent as MouseEvent;
        this.tooltipX = me.clientX + 12;
        this.tooltipY = me.clientY - 14;
        (this.map.getTargetElement() as HTMLElement).style.cursor = 'pointer';
      } else {
        this.tooltipVisible = false;
        (this.map.getTargetElement() as HTMLElement).style.cursor = '';
      }
    });

    this.pinsLayer = new VectorLayer({ source: new VectorSource({ features: [] }) });
    this.map.addLayer(this.pinsLayer);

    if (this.todasFarmacias.length > 0) this.mostrarDirectorioEnMapa(this.todasFarmacias);
  }

  // ── Pins: directorio ─────────────────────────────────────────────────
  mostrarDirectorioEnMapa(farmacias: Farmacia[]): void {
    const features = farmacias.map(farmacia => {
      const coords  = fromLonLat([farmacia.properties.longitude, farmacia.properties.latitude]);
      const feature = new Feature<Point>({ geometry: new Point(coords) });
      feature.setStyle(new Style({ image: new Icon({ src: this.getIconoFarmacia(farmacia), scale: 0.6, anchor: [0.5, 1] }) }));
      feature.setProperties({ farmacia });
      return feature;
    });
    this.reemplazarPins(features);
  }

  // ── Pins: guardias ───────────────────────────────────────────────────
  mostrarGuardiasEnMapa(): void {
    const todas = this.getGuardiasFiltradas();

    const features: Feature<Point>[] = [];

    todas.forEach(guardia => {
      // Buscar en el directorio una farmacia con el mismo teléfono o nombre similar
      const match = this.buscarEnDirectorio(guardia);
      if (!match) return;

      const coords  = fromLonLat([match.properties.longitude, match.properties.latitude]);
      const feature = new Feature<Point>({ geometry: new Point(coords) });
      feature.setStyle(new Style({
        image: new Icon({ src: this.iconoGuardia(guardia.provincia), scale: 0.6, anchor: [0.5, 1] })
      }));
      feature.setProperties({ guardia });
      features.push(feature);
    });

    this.reemplazarPins(features);

    if (todas.length > 0 && features.length === 0) {
      this.snackBar.open(
        'No se encontraron coordenadas para las farmacias de guardia. El directorio puede estar cargando.',
        'OK', { duration: 5000 }
      );
    }
  }

  /** Busca en el directorio por teléfono (en cualquier campo) o por nombre parcial */
  buscarEnDirectorio(guardia: FarmaciaGuardia): Farmacia | undefined {
    // El scraper de Bizkaia mezcla los campos (teléfono en municipio, etc.)
    // → buscar un nº de 9 dígitos en TODOS los campos de la guardia
    const campos = [guardia.telefono, guardia.municipio, guardia.nombre, guardia.direccion]
      .filter(Boolean);

    for (const campo of campos) {
      const soloDigitos = campo.replace(/\D/g, '');
      if (soloDigitos.length >= 9) {
        const ultimos9 = soloDigitos.slice(-9);
        const match = this.todasFarmacias.find(f => {
          const fTel = (f.properties.phone ?? f.properties.telefono ?? '').replace(/\D/g, '');
          return fTel.length >= 9 && fTel.slice(-9) === ultimos9;
        });
        if (match) return match;
      }
    }

    // Fallback: buscar por apellido + municipio en cualquier campo
    const textoGuardia = campos.join(' ').toLowerCase();
    return this.todasFarmacias.find(f => {
      const props = f.properties as any;
      const titular = (props['titular1'] ?? props.documentName ?? '').toLowerCase();
      const muni = (f.properties.municipality ?? '').toLowerCase();

      const primerApellido = (titular.split(',')[0]?.trim().split(/\s+/)[0]) ?? '';

      return primerApellido.length > 3
        && textoGuardia.includes(primerApellido)
        && muni.length > 3
        && textoGuardia.includes(muni.slice(0, 5));
    });
  }

  private reemplazarPins(features: Feature<Point>[]): void {
    if (this.pinsLayer) this.map.removeLayer(this.pinsLayer);
    this.pinsLayer = new VectorLayer({ source: new VectorSource({ features }) });
    this.map.addLayer(this.pinsLayer);

    if (features.length > 0) {
      const src = this.pinsLayer.getSource() as VectorSource;
      const ext = src?.getExtent();
      if (ext && isFinite(ext[0])) {
        this.map.getView().fit(ext, { duration: 600, padding: [60,60,60,60], maxZoom: 16 });
      }
    }
  }

  // ── Iconos ────────────────────────────────────────────────────────────
  getIconoFarmacia(farmacia: Farmacia): string {
    const t = (farmacia.properties.territory ?? '').toUpperCase();
    const color = t.includes('ARABA') || t.includes('ÁLAVA') || t.includes('ALAVA') ? '#DC143C'
                : t.includes('BIZKAIA') ? '#4169E1'
                : '#9932CC';
    return this.svgPin(color);
  }

  iconoGuardia(provincia: string): string {
    const p = provincia.toUpperCase();
    const color = p.includes('ARABA') ? '#DC143C'
                : p.includes('BIZKAIA') ? '#4169E1'
                : '#9932CC';
    return this.svgPin(color);
  }

  private svgPin(color: string): string {
    const col = color.replace('#', '%23');
    // SVG como URI encodado — evita cualquier problema con btoa/UTF-8
    return `data:image/svg+xml,%3Csvg xmlns='http%3A//www.w3.org/2000/svg' width='40' height='50' viewBox='0 0 40 50'%3E%3Cpath d='M20 0 L40 15 L40 35 L20 50 L0 35 L0 15 Z' fill='${col}' stroke='%23fff' stroke-width='2'/%3E%3Crect x='15' y='10' width='10' height='30' rx='2' fill='%23fff'/%3E%3Crect x='5' y='20' width='30' height='10' rx='2' fill='%23fff'/%3E%3C/svg%3E`;
  }

  // ── Popup directorio ─────────────────────────────────────────────────
  onSelectFarmacia(farmacia: Farmacia, pixel: number[]): void {
    this.farmaciaSeleccionada = farmacia;
    this.guardiaSeleccionada  = null;
    this.tooltipVisible = false;
    this.popupPosition  = { x: pixel[0], y: pixel[1] };
    this.popupVisible   = true;
  }

  // ── Popup guardia ────────────────────────────────────────────────────
  onSelectGuardia(guardia: FarmaciaGuardia, pixel: number[]): void {
    this.guardiaSeleccionada  = guardia;
    this.farmaciaSeleccionada = null;
    this.tooltipVisible = false;
    this.popupPosition  = { x: pixel[0], y: pixel[1] };
    this.popupVisible   = true;
  }

  cerrarPopup(): void {
    this.popupVisible         = false;
    this.farmaciaSeleccionada = null;
    this.guardiaSeleccionada  = null;
  }

  // ── Click en farmacia de la lista de guardias → zoom al pin ────────
  onClickGuardiaItem(guardia: FarmaciaGuardia): void {
    // Marcar como seleccionada en la lista
    this.guardiaSeleccionada = guardia;
    this.farmaciaSeleccionada = null;

    // Buscar coordenadas en el directorio
    const match = this.buscarEnDirectorio(guardia);
    if (match) {
      const coords = fromLonLat([match.properties.longitude, match.properties.latitude]);

      // Animar el mapa hacia la farmacia
      this.map.getView().animate({
        center: coords,
        zoom: 16,
        duration: 600
      });
    } else {
      this.snackBar.open(
        this.currentLang === 'eu'
          ? 'Ezin izan da farmazia mapan aurkitu'
          : 'No se encontró la farmacia en el mapa',
        'OK', { duration: 3000 }
      );
    }
  }

  // ── Filtros directorio ────────────────────────────────────────────────
  onChangeProvincia(): void {
    if (this.provinciaSeleccionada) {
      this.municipios      = this.farmaciasService.getMunicipios(this.provinciaSeleccionada);
      this.municipioEnabled = true;
    } else {
      this.municipios       = [];
      this.municipioSeleccionado = '';
      this.municipioEnabled = false;
    }
    this.aplicarFiltros();
  }

  onChangeMunicipio(): void { this.aplicarFiltros(); }

  onCheckTipoGuardia(tipo: TipoGuardia, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) {
      if (!this.tiposGuardiaSeleccionados.includes(tipo)) this.tiposGuardiaSeleccionados.push(tipo);
    } else {
      this.tiposGuardiaSeleccionados = this.tiposGuardiaSeleccionados.filter(t => t !== tipo);
    }
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    this.cerrarPopup();
    this.farmaciasMostradas = this.farmaciasService.filtrarFarmacias(
      this.provinciaSeleccionada  || undefined,
      this.municipioSeleccionado  || undefined,
      this.tiposGuardiaSeleccionados.length > 0 ? this.tiposGuardiaSeleccionados : undefined
    );
    if (this.farmaciasMostradas.length === 0 && this.tiposGuardiaSeleccionados.length > 0) {
      this.snackBar.open(
        'El directorio no incluye datos de turno. Usa "Guardia HOY" para ver las farmacias de guardia actuales.',
        'OK', { duration: 6000 }
      );
    } else if (this.farmaciasMostradas.length === 0) {
      this.snackBar.open('No se encontraron farmacias con esos filtros', 'OK', { duration: 3000 });
    }
    this.mostrarDirectorioEnMapa(this.farmaciasMostradas);
  }

  limpiarFiltros(): void {
    this.provinciaSeleccionada        = '';
    this.municipioSeleccionado        = '';
    this.tiposGuardiaSeleccionados    = [];
    this.municipios                   = [];
    this.municipioEnabled             = false;
    this.farmaciasMostradas           = this.todasFarmacias;
    this.mostrarDirectorioEnMapa(this.todasFarmacias);
    this.cerrarPopup();
    this.map.getView().fit(this.euskadiExtent, { duration: 400, padding: [30,30,30,30], maxZoom: 9 });
  }

  // ── Guardia: lista por provincia ──────────────────────────────────────
  getGuardiasFiltradas(): FarmaciaGuardia[] {
    if (!this.guardias) return [];
    const p = this.guardiasProvinciaSel;
    let lista: FarmaciaGuardia[];
    if (!p)               lista = [...this.guardias.gipuzkoa, ...this.guardias.alava, ...this.guardias.bizkaia];
    else if (p === 'GIPUZKOA') lista = [...this.guardias.gipuzkoa];
    else if (p === 'ARABA')    lista = [...this.guardias.alava];
    else if (p === 'BIZKAIA')  lista = [...this.guardias.bizkaia];
    else lista = [];

    // Filtrar por municipio si viene heredado del directorio
    if (this.guardiasMunicipioFiltro) {
      const muni = this.guardiasMunicipioFiltro.toLowerCase();
      lista = lista.filter(g => {
        // Solo municipio y dirección (Bizkaia pone el municipio en dirección)
        // NO incluir nombre: apellidos como "Ercilla Arrasate" darían falsos positivos
        const texto = [g.municipio, g.direccion].join(' ').toLowerCase();
        return texto.includes(muni.slice(0, 5));
      });
    }

    // Deduplicar: el scraper devuelve una entrada por turno (día, noche, voluntaria)
    const vistos = new Set<string>();
    lista = lista.filter(g => {
      const clave = `${g.telefono}-${g.nombre}`.toLowerCase().replace(/\s/g, '');
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });

    return lista.sort((a, b) => (a.municipio ?? '').localeCompare(b.municipio ?? '', 'es'));
  }

  onCambioProvinciaGuardias(): void {
    // Al cambiar provincia manualmente, limpiar filtro de municipio heredado
    this.guardiasMunicipioFiltro = '';
    this.mostrarGuardiasEnMapa();
  }

  limpiarFiltroMunicipioGuardias(): void {
    // Volver al directorio mostrando todas las farmacias del municipio seleccionado
    this.cambiarVista('directorio');
  }

  // ── Helpers UI ────────────────────────────────────────────────────────
  getNombreFarmacia(farmacia: Farmacia): string {
    const p = farmacia.properties as any;
    const raw = p.titular1 ?? p.titular ?? p.documentName ?? p.documentname ?? p.nombre ?? '';
    return raw ? `Farmacia ${this.formatearNombre(raw)}` : 'Farmacia';
  }

  formatearNombre(nombre: string): string {
    if (!nombre) return '';
    if (nombre.includes(',')) {
      const [apellidos, nom] = nombre.split(',').map((s: string) => s.trim());
      nombre = `${nom} ${apellidos}`;
    }
    return nombre.toLowerCase().split(/\s+/)
      .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  toTitleCase(text: string): string {
    if (!text) return '';
    const lower = ['de','y','el','la','los','las','del'];
    return text.toLowerCase().split(/[\s/-]+/)
      .map(w => lower.includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ').replace(/\s+\//g,'/').replace(/\/\s+/g,'/');
  }

  getTiposGuardiaFarmacia(farmacia: Farmacia): string[] {
    const tipos: string[] = [];
    if (farmacia.properties.guardia24h)        tipos.push('24h');
    if (farmacia.properties.guardiaDiurna)     tipos.push(this.currentLang === 'eu' ? 'Egunekoa' : 'Diurna');
    if (farmacia.properties.guardiaNocturna)   tipos.push(this.currentLang === 'eu' ? 'Gauekoa'  : 'Nocturna');
    if (farmacia.properties.guardiaLaborables) tipos.push(this.currentLang === 'eu' ? 'Lanegunak': 'Laborables');
    if (farmacia.properties.guardiaFestivos)   tipos.push(this.currentLang === 'eu' ? 'Jaiegunak': 'Festivos');
    return tipos;
  }

  getUrlConsultaGuardia(provincia: string | undefined): string {
    const urls: Record<string,string> = {
      'GIPUZKOA': 'https://www.cofgipuzkoa.eus/ciudadano/farmacias-gipuzkoa/farmacias-de-guardia-2/',
      'Gipuzkoa': 'https://www.cofgipuzkoa.eus/ciudadano/farmacias-gipuzkoa/farmacias-de-guardia-2/',
      'BIZKAIA':  'https://www.cofbizkaia.eus/farmacia_de_guardia/',
      'Bizkaia':  'https://www.cofbizkaia.eus/farmacia_de_guardia/',
      'ARABA':    'https://cofalava.org/farmacias-de-guardia/',
      'Araba':    'https://cofalava.org/farmacias-de-guardia/',
      'ALAVA':    'https://cofalava.org/farmacias-de-guardia/'
    };
    return urls[provincia ?? ''] ?? 'https://www.cofgipuzkoa.eus/ciudadano/farmacias-gipuzkoa/farmacias-de-guardia-2/';
  }

  getTipoGuardiaLabel(tipo: TipoGuardiaOption): string {
    return this.currentLang === 'eu' ? tipo.labelEU : tipo.label;
  }

  cambiarIdioma(lang: 'es' | 'eu'): void {
    this.currentLang = lang;
    this.translate.use(lang);
  }

  irAInicio(): void { this.limpiarFiltros(); }
}