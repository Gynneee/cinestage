import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, Search, X } from "lucide-react";
import { toast } from "../store/ui";
import { checkLocalBridge } from "../modules/cull/localFsClient";

export interface GeoSuggestion {
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
}

async function fetchSuggestions(term: string): Promise<GeoSuggestion[]> {
  if (await checkLocalBridge()) {
    try {
      const r = await fetch(`/api/localfs/geocode?q=${encodeURIComponent(term)}`);
      if (r.ok && (r.headers.get("content-type") ?? "").includes("application/json")) {
        const j = await r.json();
        if (Array.isArray(j.results)) return j.results;
      }
    } catch {
      // fallback direct
    }
  }
  const r2 = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(term)}&limit=6`);
  if (!r2.ok) throw new Error("Network error");
  const d = await r2.json();
  return (d.features ?? []).map((f: any) => {
    const p = f.properties ?? {};
    const coords = f.geometry?.coordinates ?? [0, 0];
    const name = p.name || p.street || p.city || term;
    const sub = [p.street, p.district, p.city, p.state, p.country]
      .filter((x) => x && x !== name)
      .slice(0, 3)
      .join(", ");
    return { name: String(name), subtitle: sub, lat: Number(coords[1]), lng: Number(coords[0]) };
  });
}

export function LocationSearch({
  onSelect,
  placeholder = "Search location, landmark, city…",
}: {
  onSelect: (loc: { lat: number; lng: number; label: string }) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [hiIdx, setHiIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    let alive = true;
    const t = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetchSuggestions(trimmed);
        if (!alive) return;
        setSuggestions(res);
        setHiIdx(0);
        setOpen(res.length > 0);
      } catch {
        if (alive) setSuggestions([]);
      } finally {
        if (alive) setSearching(false);
      }
    }, 280);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const pick = (s: GeoSuggestion) => {
    const lbl = s.subtitle ? `${s.name}, ${s.subtitle.split(",")[0]}` : s.name;
    setQuery(lbl);
    setOpen(false);
    onSelect({ lat: Number(s.lat.toFixed(5)), lng: Number(s.lng.toFixed(5)), label: lbl });
    toast(`Location set to ${lbl}`, "good");
  };

  const runSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    if (open && suggestions[hiIdx]) return pick(suggestions[hiIdx]);
    setSearching(true);
    try {
      const res = await fetchSuggestions(trimmed);
      if (!res.length) toast("Location not found — try a nearby city or landmark.", "bad");
      else {
        setSuggestions(res);
        pick(res[0]);
      }
    } catch {
      toast("Location search requires internet.", "bad");
    } finally {
      setSearching(false);
    }
  };

  const useGps = () => {
    if (!navigator.geolocation) return toast("Geolocation not supported", "bad");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const lat = Number(p.coords.latitude.toFixed(5));
        const lng = Number(p.coords.longitude.toFixed(5));
        setQuery("Current GPS location");
        onSelect({ lat, lng, label: "Current GPS location" });
        toast("Location updated from GPS", "good");
      },
      (e) => toast(`GPS error: ${e.message}`, "bad"),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <div ref={wrapRef} className="relative flex items-center gap-1">
      <div className="relative w-52 sm:w-68">
        <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim" />
        <input
          className="input h-7 pl-7 pr-7 text-xs"
          placeholder={placeholder}
          value={query}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && suggestions.length) {
              e.preventDefault();
              setOpen(true);
              setHiIdx((i) => (i + 1) % suggestions.length);
            } else if (e.key === "ArrowUp" && suggestions.length) {
              e.preventDefault();
              setHiIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              runSearch();
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setSuggestions([]);
              setOpen(false);
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-dim hover:text-ink"
            aria-label="Clear search"
          >
            <X size={12} />
          </button>
        )}

        {open && suggestions.length > 0 && (
          <div className="card absolute left-0 right-0 top-[calc(100%+6px)] z-[600] max-h-72 overflow-y-auto p-1 shadow-2xl shadow-black/60">
            {suggestions.map((s, idx) => (
              <button
                key={`${s.lat}-${s.lng}-${idx}`}
                type="button"
                onMouseEnter={() => setHiIdx(idx)}
                onClick={() => pick(s)}
                className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                  idx === hiIdx ? "bg-tint text-ink" : "text-dim hover:bg-fill hover:text-ink"
                }`}
              >
                <MapPin size={13} className={`mt-0.5 shrink-0 ${idx === hiIdx ? "text-accent" : "text-dim"}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-ink">{s.name}</div>
                  {s.subtitle && <div className="truncate text-[11px] text-dim">{s.subtitle}</div>}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        className="btn btn-icon btn-sm"
        onClick={runSearch}
        disabled={searching}
        title="Search location"
        aria-label="Search location"
      >
        <Search size={13} />
      </button>
      <button className="btn btn-icon btn-sm" onClick={useGps} title="Use GPS location" aria-label="Use GPS location">
        <LocateFixed size={13} />
      </button>
    </div>
  );
}
