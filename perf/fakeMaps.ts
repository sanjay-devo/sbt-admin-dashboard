// Fake Google Maps: counts marker work so marker churn per GPS tick can be measured.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const maps = { created: 0, setPosition: 0, setIcon: 0, setTitle: 0, setZIndex: 0, fitBounds: 0, removed: 0,
  reset() { this.created = 0; this.setPosition = 0; this.setIcon = 0; this.setTitle = 0; this.setZIndex = 0; this.fitBounds = 0; this.removed = 0; } };
class LatLng { constructor(private a: number, private b: number) {} lat() { return this.a; } lng() { return this.b; } }
class Marker {
  pos: any; title = '';
  constructor(o: any) { maps.created++; this.pos = o.position; this.title = o.title; }
  addListener() { return { remove() {} }; }
  getPosition() { return this.pos ? new LatLng(this.pos.lat, this.pos.lng) : null; }
  setPosition(p: any) { maps.setPosition++; this.pos = p; }
  setIcon() { maps.setIcon++; }
  setTitle(t: string) { maps.setTitle++; this.title = t; }
  getTitle() { return this.title; }
  setZIndex() { maps.setZIndex++; }
  setMap(m: any) { if (!m) maps.removed++; }
}
class GMap { constructor() {} setOptions() {} setCenter() {} setZoom() {} panTo() {} fitBounds() { maps.fitBounds++; } }
class LatLngBounds { extend() { return this; } }
class InfoWindow { setContent() {} open() {} close() {} }
class Polyline { setOptions() {} setPath() {} setMap() {} }
(globalThis as any).google = { maps: { Marker, Map: GMap, LatLngBounds, InfoWindow, Polyline, SymbolPath: { CIRCLE: 0 }, LatLng } };
export const setOptions = () => undefined;
export const importLibrary = async (name: string) => (name === 'maps' ? { Map: GMap } : name === 'marker' ? { Marker } : {});
