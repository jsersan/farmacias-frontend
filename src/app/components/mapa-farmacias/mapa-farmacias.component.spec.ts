import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslateService } from '@ngx-translate/core';
import {
  FarmaciaGuardia, FarmaciasService, RespuestaGuardias
} from '../../services/farmacias.service';
import { MapaFarmaciasComponent } from './mapa-farmacias.component';

// Pruebas de lógica: se crea la clase sin plantilla ni mapa (no hace falta TestBed)

/** 29 de diciembre de 2026 a la hora indicada (los meses empiezan en 0) */
const el29 = (hora: number, minuto = 0) => new Date(2026, 11, 29, hora, minuto);

const farmacia = (nombre: string, horario?: string): FarmaciaGuardia => ({
  nombre, horario,
  direccion: '', municipio: 'Arrasate', provincia: 'GIPUZKOA',
  telefono: `900000${nombre.length}`
});

const dia   = farmacia('Dia', '09:00 - 22:00');
const noche = farmacia('Noche', '22:00 - 09:00');
const ayer  = farmacia('DeAyer', '22:00 - 09:00');

const respuesta = (fecha: Date): RespuestaGuardias => ({
  tipo: 'farmacias-guardia', fecha: fecha.toISOString(), total: 2,
  gipuzkoa: [dia, noche], alava: [], bizkaia: [],
  nocheAyer: [ayer], errores: []
});

describe('MapaFarmaciasComponent', () => {
  let translate: jasmine.SpyObj<TranslateService>;

  const crear = () => new MapaFarmaciasComponent(
    {} as FarmaciasService, {} as MatSnackBar, translate);

  beforeEach(() => {
    localStorage.removeItem('idioma');
    translate = jasmine.createSpyObj<TranslateService>(
      'TranslateService', ['setDefaultLang', 'getBrowserLang', 'use']);
    translate.getBrowserLang.and.returnValue('es');

    jasmine.clock().install();        // sustituye setTimeout y setInterval
    jasmine.clock().mockDate(el29(12));
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    localStorage.removeItem('idioma');
  });

  describe('estado()', () => {
    /** Componente con datos de hoy, "congelado" a la hora indicada */
    const aLas = (hora: number, minuto = 0) => {
      jasmine.clock().mockDate(el29(hora, minuto));
      const c = crear();
      c.guardias = respuesta(el29(5));
      return c;
    };

    it('de madrugada: el turno de ayer sigue abierto', () => {
      expect(aLas(6, 45).estado(ayer)).toEqual(
        { ahora: true, texto: 'De guardia ahora (hasta las 09:00)' });
    });

    it('de madrugada: los turnos de hoy aún no han empezado', () => {
      const c = aLas(6, 45);
      expect(c.estado(dia)?.texto).toBe('A partir de las 09:00');
      expect(c.estado(noche)?.texto).toBe('A partir de las 22:00');
    });

    it('a las 09:00 en punto empieza el turno de día', () => {
      expect(aLas(8, 59).estado(dia)?.ahora).toBeFalse();
      expect(aLas(9).estado(dia)?.ahora).toBeTrue();
    });

    it('a mediodía solo está abierto el turno de día', () => {
      const c = aLas(12);
      expect(c.estado(dia)?.texto).toBe('De guardia ahora (hasta las 22:00)');
      expect(c.estado(noche)?.ahora).toBeFalse();
    });

    it('a las 22:00 termina el de día y empieza el de noche', () => {
      const c = aLas(22);
      expect(c.estado(dia)).toEqual({ ahora: false, texto: 'Guardia terminada' });
      expect(c.estado(noche)).toEqual(
        { ahora: true, texto: 'De guardia ahora (hasta las 09:00)' });
    });

    it('admite varios turnos en la misma farmacia', () => {
      const doble = farmacia('Doble', '09:00 - 22:00, 22:00 - 09:00');
      expect(aLas(23).estado(doble)?.ahora).toBeTrue();
    });

    it('responde en euskera', () => {
      const c = aLas(12);
      c.currentLang = 'eu';
      expect(c.estado(dia)?.texto).toBe('Orain guardian (22:00 arte)');
    });

    it('no afirma nada si no hay horario', () => {
      expect(aLas(12).estado(farmacia('SinHorario'))).toBeNull();
    });

    it('no afirma nada con datos de hace días', () => {
      const c = aLas(12);
      c.guardias = respuesta(new Date(2026, 11, 26, 5));
      expect(c.estado(dia)).toBeNull();
    });

    it('cambia al avanzar el reloj, sin recargar', () => {
      jasmine.clock().mockDate(el29(21, 59));
      const c = crear();
      c.guardias = respuesta(el29(5));
      spyOn(c, 'cargarDatos');       // no queremos peticiones HTTP
      c.ngOnInit();                  // arranca el setInterval de un minuto

      expect(c.estado(dia)?.ahora).toBeTrue();
      jasmine.clock().tick(60_000);  // avanza el reloj y la fecha un minuto
      expect(c.estado(dia)?.texto).toBe('Guardia terminada');
    });
  });

  describe('idioma guardado en localStorage', () => {
    it('usa el del navegador la primera vez', () => {
      expect(crear().currentLang).toBe('es');
    });

    it('guarda el idioma elegido', () => {
      crear().cambiarIdioma('eu');
      expect(localStorage.getItem('idioma')).toBe('eu');
    });

    it('lo recupera al volver a abrir la app', () => {
      crear().cambiarIdioma('eu');
      expect(crear().currentLang).toBe('eu');
      expect(translate.use).toHaveBeenCalledWith('eu');
    });

    it('funciona aunque localStorage esté bloqueado', () => {
      spyOn(localStorage, 'getItem').and.throwError('SecurityError');
      spyOn(localStorage, 'setItem').and.throwError('SecurityError');
      const c = crear();
      expect(c.currentLang).toBe('es');
      expect(() => c.cambiarIdioma('eu')).not.toThrow();
    });
  });
});
