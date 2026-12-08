import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Compass } from "lucide-react";
import { moonPosition, sunPosition, sunTimes } from "./sun";

function offsetPoint(lat: number, lng: number, bearingDeg: number, distM: number): [number, number] {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const d = distM / R;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
  const lng2 =
    lng1 +
    Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [(lat2 * 180) / Math.PI, (lng2 * 180) / Math.PI];
}

export function SunMap({
  lat,
  lng,
  dateStr,
  minutes,
  onPickLocation,
  heightClass = "h-[380px]",
}: {
  lat: number;
  lng: number;
  dateStr: string;
  minutes: number;
  onPickLocation: (lat: number, lng: number) => void;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [lat, lng],
      zoom: 15,
      zoomControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => {
      onPickRef.current(e.latlng.lat, e.latlng.lng);
    });
    mapRef.current = map;
    layerRef.current = layer;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const c = map.getCenter();
    if (Math.hypot(c.lat - lat, c.lng - lng) > 0.0005) {
      map.setView([lat, lng], map.getZoom(), { animate: true });
    }
  }, [lat, lng]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const base = new Date(`${dateStr}T00:00:00`);
    const curDate = new Date(base.getTime() + minutes * 60000);
    const t = sunTimes(base, lat, lng);
    const sun = sunPosition(curDate, lat, lng);
    const moon = moonPosition(curDate, lat, lng);

    const rayLen = 850;
    const drawRay = (az: number, color: string, weight: number, dash?: string, len = rayLen) => {
      const end = offsetPoint(lat, lng, az, len);
      L.polyline([[lat, lng], end], { color, weight, dashArray: dash, opacity: 0.9 }).addTo(layer);
    };

    if (t.sunrise) {
      const sr = sunPosition(t.sunrise, lat, lng);
      drawRay(sr.azimuth, "#f5c26b", 2.5, "6 4");
    }
    if (t.sunset) {
      const ss = sunPosition(t.sunset, lat, lng);
      drawRay(ss.azimuth, "#ef8a80", 2.5, "6 4");
    }
    if (moon.altitude > -6) {
      drawRay(moon.azimuth, "#89a7e0", 2, "3 5", rayLen * 0.75);
    }
    drawRay(
      sun.azimuth,
      "#f2ab84",
      4,
      undefined,
      rayLen * (0.45 + 0.55 * Math.max(0, Math.cos((sun.altitude * Math.PI) / 180))),
    );

    L.circleMarker([lat, lng], {
      radius: 7,
      fillColor: "#f2ab84",
      color: "#15161b",
      weight: 2,
      fillOpacity: 1,
    }).addTo(layer);
  }, [lat, lng, dateStr, minutes]);

  return (
    <div className="card flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-ink">
          <Compass size={14} className="text-accent" /> 2D Compass &amp; Azimuth Map
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-dim">
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f5c26b]" /> Sunrise
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#f2ab84]" /> Sun
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#ef8a80]" /> Sunset
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-[#89a7e0]" /> Moon
          </span>
        </div>
      </div>
      <div ref={containerRef} className={`${heightClass} w-full`} />
      <div className="border-t border-line bg-panel px-3 py-1.5 text-[11px] text-dim">
        Click anywhere on the map to reposition the shoot pin.
      </div>
    </div>
  );
}
