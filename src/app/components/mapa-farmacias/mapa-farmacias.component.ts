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
import { getDistance } from 'ol/sphere';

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
  guardiasMunicipioFiltro = '';       // municipio seleccionado en la vista guardias // municipio heredado a aplicar tras cargar guardias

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
    // Manda el idioma elegido antes; si no hay, el del navegador
    const idioma = this.idiomaGuardado() ?? this.translate.getBrowserLang();
    this.currentLang = idioma === 'eu' ? 'eu' : 'es';
    this.translate.use(this.currentLang);
  }

  // localStorage puede fallar (modo privado, almacenamiento bloqueado)
  private idiomaGuardado(): string | null {
    try { return localStorage.getItem('idioma'); } catch { return null; }
  }

  ngOnInit(): void {
    // Actualiza el estado "de guardia ahora" cada minuto
    setInterval(() => this.ahora = new Date(), 60000);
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

    // Siempre cargar TODAS las provincias; el filtrado se hace en el cliente
    this.farmaciasService.cargarGuardias().subscribe({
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

          // Ajustar el nombre del municipio elegido al de los datos recién cargados
          this.guardiasMunicipioFiltro = this.municipioDeGuardia(this.guardiasMunicipioFiltro);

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
  // ── La provincia y el municipio se mantienen al cambiar de vista ──────

  /**
   * Busca un municipio en una lista aunque esté escrito de otra forma:
   * "ARRASATE / MONDRAGÓN" (directorio) = "Arrasate Mondragón" (guardias)
   */
  private buscarMunicipio(nombre: string, lista: string[]): string | undefined {
    const palabras = (t: string) => this.normalizar(t).split(/[^a-z0-9]+/).filter(Boolean);
    const buscado = palabras(nombre);
    return lista.find(m => palabras(m).join(' ') === buscado.join(' '))
      // Si no, basta con que un nombre contenga todas las palabras del otro
      ?? lista.find(m => {
        const otro = palabras(m);
        const [corto, largo] = otro.length < buscado.length ? [otro, buscado] : [buscado, otro];
        return corto.length > 0 && corto.every(p => largo.includes(p));
      });
  }

  /** Traduce el municipio elegido al nombre que usan los datos de guardia */
  private municipioDeGuardia(nombre: string): string {
    this.guardiasMunicipioFiltro = '';   // para que la lista no incluya el anterior
    if (!nombre) return '';
    // Si hoy no tiene guardia se conserva igualmente la selección
    return this.buscarMunicipio(nombre, this.getMunicipiosGuardia()) ?? nombre;
  }

  private copiarFiltrosAGuardias(): void {
    this.guardiasProvinciaSel = this.provinciaSeleccionada.toUpperCase();
    this.guardiasMunicipioFiltro = this.municipioDeGuardia(this.municipioSeleccionado);
  }

  private copiarFiltrosADirectorio(): void {
    let provincia = this.guardiasProvinciaSel;
    const municipio = this.guardiasMunicipioFiltro
      ? this.buscarMunicipio(this.guardiasMunicipioFiltro,
          this.farmaciasService.getMunicipios(provincia || undefined)) ?? ''
      : '';

    // En el directorio el municipio necesita provincia: se deduce si hace falta
    if (municipio && !provincia) {
      provincia = this.farmaciasService.filtrarFarmacias(undefined, municipio)[0]?.properties.territory ?? '';
    }

    this.provinciaSeleccionada = provincia;
    this.municipios            = provincia ? this.farmaciasService.getMunicipios(provincia) : [];
    this.municipioEnabled      = !!provincia;
    this.municipioSeleccionado = municipio;
  }

  cambiarVista(vista: VistaActiva): void {
    if (vista === this.vistaActiva) return;
    this.vistaActiva = vista;
    this.cerrarPopup();

    if (vista === 'guardias') {
      this.copiarFiltrosAGuardias();
      if (!this.guardias) this.cargarGuardias();
      else this.mostrarGuardiasEnMapa();
    } else {
      this.copiarFiltrosADirectorio();
      this.tiposGuardiaSeleccionados = [];
      this.farmaciasMostradas = this.filtrarDirectorio();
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
    this.popupPosition  = this.ajustarPosicionPopup(pixel);
    this.popupVisible   = true;
  }

  // ── Popup guardia ────────────────────────────────────────────────────
  onSelectGuardia(guardia: FarmaciaGuardia, pixel: number[]): void {
    this.guardiaSeleccionada  = guardia;
    this.farmaciaSeleccionada = null;
    this.tooltipVisible = false;
    this.popupPosition  = this.ajustarPosicionPopup(pixel);
    this.popupVisible   = true;
  }

  /**
   * Ajusta (clamp) la posición del popup para que no se salga del mapa.
   * El popup se ancla por su esquina superior izquierda en (left, top), así que
   * ocupa [x, x+ancho] en horizontal y [y, y+alto] en vertical. Si se sale por
   * algún borde, lo recolocamos hacia dentro.
   * Como el popup usa *ngIf y aún no está en el DOM al hacer clic, usamos
   * dimensiones estimadas a partir del CSS (suficiente para el encuadre).
   */
  private ajustarPosicionPopup(pixel: number[]): { x: number; y: number } {
    const mapEl = this.map.getTargetElement() as HTMLElement;
    const w = mapEl?.clientWidth  ?? window.innerWidth;
    const h = mapEl?.clientHeight ?? window.innerHeight;

    // En móvil/tablet el CSS ya centra el popup con position:fixed, así que
    // la posición en píxeles se ignora; no hace falta clamp aquí.
    if (w <= 1024) return { x: pixel[0], y: pixel[1] };

    // Estimaciones (ver .farmacia-popup en el SCSS): ancho ~470, alto máx ~520.
    const popupW = 470;
    const popupH = 520;
    const margen = 12;            // separación mínima con el borde del mapa

    let x = pixel[0];
    let y = pixel[1];

    // Eje X: el popup ocupa [x, x + popupW]
    if (x + popupW > w - margen) x = w - margen - popupW;   // se salía por la derecha
    if (x < margen)             x = margen;                 // se salía por la izquierda

    // Eje Y: el popup ocupa [y, y + popupH]
    if (y + popupH > h - margen) y = h - margen - popupH;   // se salía por abajo
    if (y < margen)             y = margen;                 // se salía por arriba

    return { x, y };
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

    // En móvil y tablet, tocar la lista abre además la ficha
    if (window.innerWidth <= 1024) this.popupVisible = true;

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
    this.municipioSeleccionado = '';
    if (this.provinciaSeleccionada) {
      this.municipios      = this.farmaciasService.getMunicipios(this.provinciaSeleccionada);
      this.municipioEnabled = true;
    } else {
      this.municipios       = [];
      this.municipioEnabled = false;
    }
    this.aplicarFiltros();
  }

  onChangeMunicipio(): void { this.aplicarFiltros(); }

  // ── Ordenar por cercanía (API de geolocalización) ──────────────────────
  posicion: [number, number] | null = null;   // [longitud, latitud]
  buscandoPosicion = false;
  private distancias = new globalThis.Map<string, number>(); // "Map" es el de OpenLayers

  alternarCercania(): void {
    if (this.posicion) {                       // segundo clic: desactivar
      this.posicion = null;
      return;
    }
    const eu = this.currentLang === 'eu';
    const avisar = (mensaje: string) => this.snackBar.open(mensaje, 'OK', { duration: 6000 });

    if (!navigator.geolocation) {
      avisar(eu ? 'Nabigatzaileak ez du kokapenik onartzen'
                : 'Este navegador no permite obtener la ubicación');
      return;
    }

    this.buscandoPosicion = true;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        this.distancias.clear();
        this.posicion = [coords.longitude, coords.latitude];
        this.buscandoPosicion = false;
      },
      error => {
        this.buscandoPosicion = false;
        avisar(error.code === error.PERMISSION_DENIED
          ? (eu ? 'Kokapen-baimena ukatuta dago' : 'No has dado permiso para usar tu ubicación')
          : (eu ? 'Ezin izan da kokapena lortu' : 'No se ha podido obtener tu ubicación'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }

  /** Metros en línea recta; MAX_SAFE_INTEGER si no se conocen las coordenadas */
  private distancia(g: FarmaciaGuardia): number {
    if (!this.posicion) return Number.MAX_SAFE_INTEGER;
    const clave = this.clave(g);
    let metros = this.distancias.get(clave);
    if (metros === undefined) {
      const match = this.buscarEnDirectorio(g);
      metros = match
        ? getDistance(this.posicion, [+match.properties.longitude, +match.properties.latitude])
        : Number.MAX_SAFE_INTEGER;
      // No guardar en caché mientras el directorio no esté cargado
      if (this.todasFarmacias.length) this.distancias.set(clave, metros);
    }
    return metros;
  }

  distanciaTexto(g: FarmaciaGuardia): string {
    const m = this.distancia(g);
    if (m === Number.MAX_SAFE_INTEGER) return '';
    return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  }

  // ── Buscador por nombre (común a las dos vistas) ──────────────────────
  busquedaNombre = '';

  /** Minúsculas y sin tildes, para comparar textos */
  private normalizar(texto: string): string {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  /** True si el nombre contiene todas las palabras escritas, en cualquier orden */
  private coincideNombre(nombre: string): boolean {
    const n = this.normalizar(nombre);
    return this.normalizar(this.busquedaNombre).split(/\s+/).every(palabra => n.includes(palabra));
  }

  private filtrarDirectorio(): Farmacia[] {
    return this.farmaciasService.filtrarFarmacias(
      this.provinciaSeleccionada || undefined,
      this.municipioSeleccionado || undefined,
      this.tiposGuardiaSeleccionados.length > 0 ? this.tiposGuardiaSeleccionados : undefined
    ).filter(f => this.coincideNombre(this.getNombreFarmacia(f)));
  }

  onBuscarNombre(): void {
    this.cerrarPopup();
    if (this.vistaActiva === 'guardias') {
      this.mostrarGuardiasEnMapa();
    } else {
      this.farmaciasMostradas = this.filtrarDirectorio();
      this.mostrarDirectorioEnMapa(this.farmaciasMostradas);
    }
  }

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
    this.farmaciasMostradas = this.filtrarDirectorio();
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
    this.busquedaNombre               = '';
    this.tiposGuardiaSeleccionados    = [];
    this.municipios                   = [];
    this.municipioEnabled             = false;
    this.farmaciasMostradas           = this.todasFarmacias;
    this.mostrarDirectorioEnMapa(this.todasFarmacias);
    this.cerrarPopup();
    this.map.getView().fit(this.euskadiExtent, { duration: 400, padding: [30,30,30,30], maxZoom: 9 });
  }

  // ── Estado según la hora (del dispositivo) ────────────────────────────
  ahora = new Date();

  private clave(g: FarmaciaGuardia): string {
    return `${g.telefono}-${g.nombre}`.toLowerCase().replace(/\s/g, '');
  }

  /** Convierte el horario en tramos [inicio, fin] en minutos */
  private tramos(g: FarmaciaGuardia): [number, number][] {
    return Array.from(
      (g.horario ?? '').matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g),
      m => [+m[1] * 60 + +m[2], +m[3] * 60 + +m[4]] as [number, number]
    );
  }

  private minutos(): number {
    return this.ahora.getHours() * 60 + this.ahora.getMinutes();
  }

  private hhmm(min: number): string {
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(Math.floor(min / 60))}:${dos(min % 60)}`;
  }

  /** Turnos de ayer que todavía no han terminado */
  private activasDeAyer(): FarmaciaGuardia[] {
    if (!this.guardias) return [];
    const ayer = new Date(this.ahora);
    ayer.setDate(ayer.getDate() - 1);
    const dia = new Date(this.guardias.fecha).toDateString();

    let lista: FarmaciaGuardia[] = [];
    if (dia === this.ahora.toDateString()) {
      lista = this.guardias.nocheAyer ?? [];
    } else if (dia === ayer.toDateString()) {
      // Pasada la medianoche y aún sin actualizar: lo recibido es "ayer"
      lista = [...this.guardias.gipuzkoa, ...this.guardias.alava, ...this.guardias.bizkaia];
    }
    const t = this.minutos();
    return lista.filter(g => this.tramos(g).some(([ini, fin]) => fin <= ini && t < fin));
  }

  estado(g: FarmaciaGuardia): { ahora: boolean; texto: string } | null {
    const eu = this.currentLang === 'eu';
    const t = this.minutos();
    const hasta = (fin: number) => ({
      ahora: true,
      texto: eu ? `Orain guardian (${this.hhmm(fin)} arte)` : `De guardia ahora (hasta las ${this.hhmm(fin)})`
    });

    const deAyer = this.activasDeAyer().find(a => this.clave(a) === this.clave(g));
    if (deAyer) {
      const tramo = this.tramos(deAyer).find(([ini, fin]) => fin <= ini && t < fin);
      if (tramo) return hasta(tramo[1]);
    }

    // Con datos de otro día no se puede afirmar nada
    if (this.datosCaducados()) return null;

    const tramos = this.tramos(g);
    if (!tramos.length) return null;

    const activo = tramos.find(([ini, fin]) => t >= ini && (fin <= ini || t < fin));
    if (activo) return hasta(activo[1]);

    const proximos = tramos.map(([ini]) => ini).filter(ini => ini > t);
    if (proximos.length) {
      const ini = this.hhmm(Math.min(...proximos));
      return { ahora: false, texto: eu ? `Guardia ${ini}etatik aurrera` : `A partir de las ${ini}` };
    }
    return { ahora: false, texto: eu ? 'Guardia amaituta' : 'Guardia terminada' };
  }

  /** Antes de las 09:00: provincias de las que falta la guardia que empezó ayer */
  provinciasSinNoche(): { codigo: string; nombre: string }[] {
    if (!this.guardias || this.minutos() >= 9 * 60) return [];
    const deAyer = this.activasDeAyer();

    return ([
      ['alava',    'ARABA',    'Araba / Álava'],
      ['bizkaia',  'BIZKAIA',  'Bizkaia'],
      ['gipuzkoa', 'GIPUZKOA', 'Gipuzkoa']
    ] as const)
      .filter(([, codigo]) => !this.guardiasProvinciaSel || this.guardiasProvinciaSel === codigo)
      .filter(([clave, codigo]) =>
        !deAyer.some(g => g.provincia === codigo) &&
        !this.guardias![clave].some(g => this.estado(g)?.ahora))
      .map(([, codigo, nombre]) => ({ codigo, nombre }));
  }

  // ── Datos antiguos ────────────────────────────────────────────────────
  /** True si la respuesta del backend no es de hoy */
  datosCaducados(): boolean {
    return !!this.guardias &&
      new Date(this.guardias.fecha).toDateString() !== new Date().toDateString();
  }

  /** Provincias sin datos de hoy, respetando los filtros */
  getAnteriores() {
    const muni = this.guardiasMunicipioFiltro.trim().toLowerCase();
    return ([
      ['alava',    'ARABA',    'Araba / Álava'],
      ['bizkaia',  'BIZKAIA',  'Bizkaia'],
      ['gipuzkoa', 'GIPUZKOA', 'Gipuzkoa']
    ] as const)
      .filter(([, codigo]) => !this.guardiasProvinciaSel || this.guardiasProvinciaSel === codigo)
      .flatMap(([clave, codigo, nombre]) => {
        const previo = this.guardias?.anteriores?.[clave];
        if (!previo) return [];
        const farmacias = previo.farmacias.filter(f =>
          (!muni || f.municipio.trim().toLowerCase() === muni) && this.coincideNombre(f.nombre));
        return [{ codigo, nombre, fecha: previo.fecha, farmacias }];
      });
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

    // Añadir los turnos de ayer que siguen abiertos
    const codigo = (g: FarmaciaGuardia) => g.provincia.toUpperCase();
    const yaEstan = new Set(lista.map(g => this.clave(g)));
    lista.push(...this.activasDeAyer().filter(g =>
      (!p || codigo(g) === p) && !yaEstan.has(this.clave(g))));

    // Filtrar por municipio seleccionado en el <select> de guardias
    if (this.guardiasMunicipioFiltro) {
      const muni = this.guardiasMunicipioFiltro.trim().toLowerCase();
      lista = lista.filter(g => (g.municipio ?? '').trim().toLowerCase() === muni);
    }

    lista = lista.filter(g => this.coincideNombre(g.nombre));

    // Deduplicar: el scraper devuelve una entrada por turno (día, noche, voluntaria)
    const vistos = new Set<string>();
    lista = lista.filter(g => {
      const clave = `${g.telefono}-${g.nombre}`.toLowerCase().replace(/\s/g, '');
      if (vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });

    // Primero las que están de guardia ahora; después, por municipio
    const abierta = (g: FarmaciaGuardia) => this.estado(g)?.ahora ? 0 : 1;
    return lista.sort((a, b) =>
      abierta(a) - abierta(b)
      || this.distancia(a) - this.distancia(b)
      || (a.municipio ?? '').localeCompare(b.municipio ?? '', 'es'));
  }

  onCambioProvinciaGuardias(): void {
    // Al cambiar provincia manualmente, limpiar filtro de municipio
    this.guardiasMunicipioFiltro = '';
    this.mostrarGuardiasEnMapa();
  }

  /** Cambio de municipio en la vista de guardias */
  onCambioMunicipioGuardias(): void {
    this.cerrarPopup();
    this.mostrarGuardiasEnMapa();
  }

  /**
   * Municipios que SÍ tienen farmacia de guardia hoy, según la provincia
   * seleccionada. Alimenta el <select> de municipio de la vista guardias.
   */
  getMunicipiosGuardia(): string[] {
    if (!this.guardias) return [];
    const p = this.guardiasProvinciaSel;
    let lista: FarmaciaGuardia[];
    if (!p)                    lista = [...this.guardias.gipuzkoa, ...this.guardias.alava, ...this.guardias.bizkaia];
    else if (p === 'GIPUZKOA') lista = this.guardias.gipuzkoa;
    else if (p === 'ARABA')    lista = this.guardias.alava;
    else if (p === 'BIZKAIA')  lista = this.guardias.bizkaia;
    else                       lista = [];

    const deAyer = this.activasDeAyer().filter(g => !p || g.provincia === p);
    // El municipio elegido aparece siempre, aunque hoy no tenga guardia
    return Array.from(new Set([...lista.map(g => g.municipio), ...deAyer.map(g => g.municipio),
                               this.guardiasMunicipioFiltro].map(m => (m ?? '').trim())))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'es'));
  }

  limpiarFiltroMunicipioGuardias(): void {
    // Quitar el filtro de municipio sin salir de la vista de guardias
    this.guardiasMunicipioFiltro = '';
    this.cerrarPopup();
    this.mostrarGuardiasEnMapa();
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

  /** Horario que envía el scraper (p. ej. "09:00 - 22:00"); vacío si no lo hay */
  getHorario(guardia: FarmaciaGuardia): string {
    return (guardia as any).horario ?? '';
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
    try { localStorage.setItem('idioma', lang); } catch { /* sin almacenamiento */ }
  }

  irAInicio(): void { this.limpiarFiltros(); }
}
