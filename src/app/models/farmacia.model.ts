// farmacia.model.ts

export interface FarmaciaProperties {
  documentid?: string;
  documentname?: string;
  documentName?: string;
  documentdescription?: string;
  turno?: string;
  address?: string;
  direccion?: string;
  municipality?: string;
  municipio?: string;
  territory?: string;
  territorio?: string;
  type?: string;
  provincia?: string;
  postalcode?: string;
  postalCode?: string;
  phone?: string;
  telefono?: string;
  fax?: string;
  email?: string;
  web?: string;
  latitude: number;
  longitude: number;
  guardiaDiurna?: boolean;
  guardiaNocturna?: boolean;
  guardia24h?: boolean;
  guardiaLaborables?: boolean;
  guardiaFestivos?: boolean;
  guardiaInfo?: string;
}

export interface Farmacia {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number]; // [longitude, latitude]
  };
  properties: FarmaciaProperties;
}

export interface FarmaciasGeoJSON {
  type: 'FeatureCollection';
  features: Farmacia[];
}

export enum TipoGuardia {
  DIURNA = 'diurna',
  NOCTURNA = 'nocturna',
  VEINTICUATRO = '24h',
  LABORABLES = 'laborables',
  FESTIVOS = 'festivos'
}

export interface FiltrosFarmacias {
  provincia?: string;
  municipio?: string;
  tipoGuardia?: TipoGuardia[];
  busqueda?: string;
}