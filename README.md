# 💊 Farmacias de Guardia · Euskadi (frontend)

Aplicación web en **Angular 15** y **OpenLayers** que muestra en un mapa las farmacias de Araba / Álava, Bizkaia y Gipuzkoa, y cuáles están **de guardia**. Disponible en castellano y euskera.

🌐 **Demo:** https://txemaserrano.com/angular/openlayer/farmacias-guardia/
⚙️ **Scraper y backend:** https://github.com/jsersan/farmacias-backend

> ⚠️ Los datos de guardia se obtienen automáticamente de las webs de los colegios farmacéuticos y pueden contener errores o estar desactualizados. **En caso de necesidad, confirma siempre en la web oficial del colegio** (ver [Fuentes](#-fuentes-de-datos)).

---

## 📚 Índice

1. [Qué hace](#-qué-hace)
2. [Arquitectura](#-arquitectura)
3. [Tecnologías](#-tecnologías)
4. [Instalación paso a paso](#-instalación-paso-a-paso)
5. [Estructura del proyecto](#-estructura-del-proyecto)
6. [Cómo funciona por dentro](#-cómo-funciona-por-dentro)
7. [Formato de los datos](#-formato-de-los-datos)
8. [Compilar y desplegar](#-compilar-y-desplegar)
9. [Solución de problemas](#-solución-de-problemas)
10. [Tareas pendientes](#-tareas-pendientes)
11. [Ejercicios propuestos](#-ejercicios-propuestos)
12. [Fuentes de datos](#-fuentes-de-datos)

---

## ✨ Qué hace

La aplicación tiene dos vistas:

| Vista | Qué muestra |
|---|---|
| 📋 **Directorio** | Todas las farmacias, filtrables por provincia y municipio |
| 🏥 **Guardia HOY** | Las farmacias de guardia del día, con su estado según la hora |

Además:

- Marcadores de colores: 🔴 Araba, 🔵 Bizkaia, 🟣 Gipuzkoa.
- Ficha emergente con dirección, municipio, teléfono y horario.
- Estado en cada guardia: *De guardia ahora*, *A partir de las…* o *Guardia terminada*.
- Avisos cuando los datos están incompletos o son antiguos.
- Selector de idioma ES / EU.

---

## 🏗 Arquitectura

El frontend **no necesita un servidor propio en producción**. Solo lee ficheros estáticos.

```mermaid
flowchart LR
    A[Webs de los colegios<br>farmacéuticos] -->|scraping| B[GitHub Actions<br>farmacias-backend]
    B -->|publica JSON| C[(GitHub Gist<br>guardias-output.json)]
    C -->|HTTP GET| D[App Angular<br>navegador]
    E[(assets/data<br>farmaziak.geojson)] -->|HTTP GET| D
    D --> F[Mapa OpenStreetMap]
```

1. Un *workflow* programado en el repositorio del backend consulta las webs de los tres colegios.
2. El resultado se guarda como JSON en un Gist.
3. La app lee ese JSON y lo cruza con el directorio para situar cada farmacia en el mapa.

**¿Por qué así?** Un navegador no puede leer libremente otras webs (lo impide la política CORS), así que el *scraping* se hace en el servidor. Publicar el resultado en un Gist evita además mantener un servidor encendido.

---

## 🧰 Tecnologías

| Tecnología | Para qué se usa |
|---|---|
| [Angular 15](https://angular.io) | Estructura de la aplicación |
| TypeScript 4.9 | Tipado estático |
| [OpenLayers](https://openlayers.org) | Mapa interactivo |
| OpenStreetMap | Teselas (imágenes) del mapa |
| RxJS | Peticiones asíncronas |
| Angular Material | Avisos emergentes (*snackbar*) |
| ngx-translate | Carga de traducciones |
| SCSS | Estilos |

---

## 🚀 Instalación paso a paso

### 1. Requisitos

- **Node.js 16 o 18** (las versiones que admite Angular 15). Compruébalo con `node -v`.
- **Git**.

### 2. Clonar

```bash
git clone https://github.com/jsersan/farmacias-frontend.git
cd farmacias-frontend
```

### 3. Instalar dependencias

```bash
npm install --legacy-peer-deps
```

> La opción `--legacy-peer-deps` es necesaria porque `@ngx-translate/core` 15 declara que requiere Angular 16 o superior, y el proyecto usa Angular 15.

### 4. Elegir de dónde salen las guardias

En desarrollo, Angular usa `src/environments/environment.ts`, que apunta a un backend local en el puerto 3000. Tienes dos opciones:

**Opción A (la más sencilla): leer el Gist.** Cambia `guardiaUrl` por:

```ts
guardiaUrl: 'https://gist.githubusercontent.com/jsersan/8eca1a9b0c453ae283c70a7cbcd9644e/raw/guardias-output.json'
```

**Opción B: levantar el backend.** En otra carpeta:

```bash
git clone https://github.com/jsersan/farmacias-backend.git
cd farmacias-backend
npm install
node server-proxy.js
```

El directorio funciona en ambos casos: si no hay backend, la app usa la copia incluida en `assets`.

### 5. Arrancar

```bash
npm start
```

Abre http://localhost:4200. Los cambios en el código recargan la página automáticamente.

> Los scripts `npm run proxy` y `npm run dev` esperan un `server-proxy.js` que **no está en este repositorio**, sino en el del backend.

---

## 📁 Estructura del proyecto

```text
farmacias-frontend/
├── src/
│   ├── app/
│   │   ├── components/mapa-farmacias/
│   │   │   ├── mapa-farmacias.component.ts     # Lógica: mapa, filtros, horarios
│   │   │   ├── mapa-farmacias.component.html   # Plantilla
│   │   │   └── mapa-farmacias.component.scss   # Estilos
│   │   ├── models/farmacia.model.ts            # Interfaces del directorio
│   │   ├── services/farmacias.service.ts       # Peticiones HTTP y filtrado
│   │   ├── app.component.ts                    # Componente raíz
│   │   └── app.module.ts                       # Módulo principal
│   ├── assets/
│   │   ├── data/farmaziak.geojson              # Directorio de farmacias
│   │   └── i18n/                               # es.json, eu.json
│   └── environments/                           # URLs de desarrollo y producción
├── angular.json                                # Configuración de compilación
├── htaccess                                    # Reglas para Apache
└── package.json
```

---

## 🔍 Cómo funciona por dentro

### Componente y servicio

El proyecto separa responsabilidades:

- **`FarmaciasService`** *obtiene* y filtra los datos. No sabe nada de la pantalla.
- **`MapaFarmaciasComponent`** *presenta* los datos y responde a lo que hace el usuario.

```ts
this.farmaciasService.cargarGuardias().subscribe(datos => {
  this.guardias = datos;
  this.mostrarGuardiasEnMapa();
});
```

`http.get()` devuelve un `Observable`: la petición no se lanza hasta que alguien se suscribe con `subscribe()`.

Si la petición falla, `catchError` devuelve una respuesta vacía con el mensaje en `errores`, para que la interfaz no se rompa.

### Cargar el directorio

`procesarGeoJSON()` unifica los nombres de campo. Por ejemplo, el municipio puede llegar como `municipality` o `municipio`:

```ts
const municipality = p.municipality ?? p.municipio ?? '';
```

El operador `??` usa el valor de la derecha solo si el de la izquierda es `null` o `undefined`.

### Situar las guardias en el mapa

Los colegios no publican coordenadas. `buscarEnDirectorio()` localiza cada farmacia en el directorio:

1. Primero, por **teléfono** (los últimos 9 dígitos).
2. Si no hay coincidencia, por **primer apellido y municipio**.

Si ningún método funciona, la farmacia aparece en la lista pero **no en el mapa**.

### Pintar el mapa

OpenLayers trabaja con la proyección Web Mercator, así que hay que convertir longitud y latitud:

```ts
const coords = fromLonLat([longitud, latitud]);   // ¡longitud primero!
```

### Calcular quién está de guardia

El horario llega como texto, por ejemplo `"09:00 - 22:00, 22:00 - 09:00"`. El método `tramos()` lo convierte en minutos desde medianoche:

| Texto | Tramo | ¿Cruza la medianoche? |
|---|---|---|
| `09:00 - 22:00` | `[540, 1320]` | No |
| `22:00 - 09:00` | `[1320, 540]` | Sí (el fin es menor que el inicio) |

**El caso difícil es la madrugada.** A las 06:00 quien está de guardia es el turno de noche que empezó **ayer**. Por eso el JSON incluye el campo `nocheAyer`.

| Hora | Turno de día | Noche de hoy |
|---|---|---|
| 06:00 | A partir de las 09:00 | A partir de las 22:00 |
| 12:00 | De guardia ahora | A partir de las 22:00 |
| 23:00 | Guardia terminada | De guardia ahora |

El estado se recalcula cada minuto con la hora del dispositivo. Los marcadores del mapa se actualizan al cambiar de filtro o recargar.

### No mostrar datos viejos como actuales

| Situación | Qué hace la app |
|---|---|
| Los datos no son de hoy | Aviso encima de la lista |
| Falla una provincia | Muestra aparte su última lista, con la fecha |
| Falta la guardia nocturna de ayer | Aviso con enlace al colegio |

### Traducciones

La mayoría de los textos de la plantilla usan una condición:

```html
{{ currentLang === 'eu' ? 'Guztiak' : 'Todas' }}
```

---

## 🗂 Formato de los datos

### Guardias (`guardias-output.json`)

```json
{
  "tipo": "farmacias-guardia",
  "fecha": "2026-12-29T05:00:00.000Z",
  "total": 1,
  "gipuzkoa": [
    {
      "nombre": "Farmacia de ejemplo",
      "direccion": "Calle Ejemplo, 1",
      "municipio": "Municipio",
      "telefono": "900000000",
      "provincia": "GIPUZKOA",
      "horario": "09:00 - 22:00"
    }
  ],
  "alava": [],
  "bizkaia": [],
  "anteriores": {},
  "nocheAyer": [],
  "errores": []
}
```

*Los valores son ficticios.* Ojo: la clave es `alava`, pero el valor del campo `provincia` es `ARABA`.

### Directorio (`farmaziak.geojson`)

Es un [GeoJSON](https://geojson.org) con propiedades como `titular1`, `direccion`, `municipio`, `cp`, `provincia`, `telefono`, `longitude` y `latitude`.

---

## 📦 Compilar y desplegar

### 1. Compilar

```bash
npm run build
```

El resultado queda en `dist/farmacias-guardia-euskadi/`. La configuración de producción usa `environment.prod.ts`.

### 2. Comprobar la ruta base

En `angular.json`, `baseHref` y `deployUrl` deben coincidir con la carpeta del servidor:

```text
/angular/openlayer/farmacias-guardia/
```

### 3. Subir

1. Copia el **contenido** de `dist/farmacias-guardia-euskadi/` a esa carpeta.
2. Si usas Apache, copia también `htaccess` **renombrado a `.htaccess`**.

### Actualizar el directorio

La app usa la copia guardada en `src/assets/data/farmaziak.geojson`. El original se publica en [Open Data Euskadi](https://opendata.euskadi.eus/contenidos/ds_localizaciones/farmacias_y_botiquines_euskadi/opendata/farmaziak.geojson). Tras sustituir el fichero, revisa que los nombres de sus propiedades sigan siendo los esperados y vuelve a compilar.

> `descargar-datos-reales.sh` llama a un `procesar-geojson.js` que no está en el repositorio, así que ahora mismo no se completa.

---

## 🛠 Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `ERESOLVE` al instalar | Conflicto de versiones | `npm install --legacy-peer-deps` |
| Página en blanco tras subirla | `baseHref` incorrecto | Revisa `angular.json` y recompila |
| `0 Unknown Error` | El servidor no responde o bloquea por CORS | Abre la URL de `guardiaUrl` en el navegador |
| 0 farmacias de guardia | El Gist está vacío o el *scraper* falló | Revisa la pestaña **Actions** del backend |
| Falta una provincia | Falló su fuente | Busca los errores en el log del *workflow* |
| En la lista pero no en el mapa | No se encontró en el directorio | Actualiza el GeoJSON |
| El código nuevo del *scraper* no se aplica | Se usó **Re-run** | Usa **Run workflow** |

Para depurar, abre las herramientas del navegador (`F12`) y mira las pestañas **Console** y **Network**.

---

## 🚧 Tareas pendientes

- [ ] Añadir la coma que falta en `angular.json` entre `assets` y `styles`. Angular compila, pero el fichero no es JSON válido.
- [ ] `capacitor.config.ts` apunta a `dist`; la compilación genera `dist/farmacias-guardia-euskadi`.
- [ ] Alinear las versiones de `@capacitor/cli` y `@capacitor/core`.
- [ ] Activar el *service worker*: existe `ngsw-config.json`, pero la aplicación no lo registra.
- [ ] Retirar ficheros sobrantes (`angular.json.bak`, `aviso-guardias-component.html`, `.DS_Store`…).
- [ ] Mover los textos de la plantilla a `es.json` y `eu.json`.
- [ ] Dividir el componente principal en componentes más pequeños.
- [ ] Añadir pruebas unitarias para el cálculo de horarios.

---

## 🎓 Ejercicios propuestos

Ideas para practicar **Desarrollo Web en Entorno Cliente**:

| Nivel | Ejercicio | Conceptos |
|---|---|---|
| 🟢 Básico | Añadir un buscador por nombre | `ngModel`, `filter()` |
| 🟢 Básico | Hacer que el teléfono de la lista permita llamar | Enlaces `tel:` |
| 🟡 Medio | Crear un *pipe* para formatear nombres | Pipes propios |
| 🟡 Medio | Guardar el idioma elegido | `localStorage` |
| 🟡 Medio | Ordenar por cercanía al usuario | API de geolocalización |
| 🔴 Avanzado | Extraer la lista de guardias a un componente | `@Input`, `@Output` |
| 🔴 Avanzado | Probar `estado()` con distintas horas | Jasmine, simulación del reloj |

---

## 🔗 Fuentes de datos

- [COF de Araba / Álava](https://cofalava.org/farmacias-de-guardia/)
- [COF de Bizkaia](https://www.cofbizkaia.eus/farmacia_de_guardia/)
- [COF de Gipuzkoa](https://www.cofgipuzkoa.eus/ciudadano/farmacias-gipuzkoa/farmacias-de-guardia-2/)
- [Open Data Euskadi](https://opendata.euskadi.eus)
- Cartografía: © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright)

---

## 👤 Autor

**José María Serrano (Txema)** · [txemaserrano.com](https://txemaserrano.com) · [@jsersan](https://github.com/jsersan)
