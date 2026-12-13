// Build-time public tile URL only. Never use a secret tile credential in web code.
export const RASTER_TILES=import.meta.env.VITE_TRANSITGO_RASTER_TILES || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
