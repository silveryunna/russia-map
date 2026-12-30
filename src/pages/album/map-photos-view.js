// 「照片地图模式」渲染器（把有 GPS 或挂点照片撒到独立 Leaflet 小地图上，缩略图气泡点按开大图；懒加载 Leaflet）
import { photoImageUrl } from '../../client/media/photo-url.js';

export function createPhotoMapController() {
  let map = null, layer = null, LRef = null, token = 0;

  async function mount(container, photos, pointsById, onPickPhoto) {
    const my = ++token;
    const L = (await import('leaflet')).default;
    if (my !== token || !container || !container.isConnected) return;
    if (!map) {
      LRef = L;
      map = L.map(container, { zoomControl: true, attributionControl: false });
      // 相册独立照片地图用 WGS84 天地图（国内）/OSM DE 混排简便：统一使用 OSM DE 瓦片保持 WGS84 投影一致（点位照片 marker 直接以 WGS84 绘制）
      L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
      layer = L.layerGroup().addTo(map);
    } else if (map.getContainer() !== container) {
      try { map.remove(); } catch { /* ignore */ }
      map = L.map(container, { zoomControl: true, attributionControl: false });
      L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
      layer = L.layerGroup().addTo(map);
    }
    layer.clearLayers();
    const bounds = [];
    for (const p of photos || []) {
      let lat = p.lat, lon = p.lon;
      if ((lat === null || lat === undefined || lon === null || lon === undefined) && Array.isArray(p.placeIds) && p.placeIds[0] && pointsById) {
        const pt = pointsById.get(p.placeIds[0]);
        if (pt) { lat = pt.lat; lon = pt.lon; }
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
      const icon = L.divIcon({
        className: 'am-map-pin-wrap',
        html: `<img class="am-map-pin" src="${photoImageUrl(p.id, 'thumb')}" alt="" style="border-color:${brand}" />`,
        iconSize: [44, 44], iconAnchor: [22, 22],
      });
      const m = L.marker([lat, lon], { icon, autoPanOnFocus: false });
      m.on('click', () => onPickPhoto(p));
      m.addTo(layer);
      bounds.push([lat, lon]);
    }
    if (bounds.length) {
      try { map.fitBounds(bounds, { padding: [36, 36], maxZoom: 13, animate: false }); } catch { /* ignore */ }
    } else {
      map.setView([35, 90], 3);
    }
    setTimeout(() => { if (map) map.invalidateSize(); }, 50);
  }

  function destroy() {
    token++;
    if (map) { try { map.remove(); } catch { /* ignore */ } map = null; layer = null; }
  }

  return { mount, destroy };
}
