export const environment = {
  production: false,
  // Directorio completo de farmacias (OpenData Euskadi via proxy local)
  apiUrl: 'http://localhost:3000/api/farmacias',
  // Guardias de HOY — fallback opcional (proxy local)
  guardiaUrl: 'http://localhost:3000/api/farmacias-guardia',
  // Guardias de HOY — fuente principal: Gist actualizado por el GitHub Action.
  // Útil tenerlo también en desarrollo para probar sin levantar el backend.
  guardiaGistUrl: 'https://gist.githubusercontent.com/jsersan/8eca1a9b0c453ae283c70a7cbcd9644e/raw/guardias-output.json'
};