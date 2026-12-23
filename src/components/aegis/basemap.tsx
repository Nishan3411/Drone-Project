import { BASEMAP_BOUNDS, type MapBounds } from "@/lib/geo";

/**
 * Offline street basemap (roads, river, parks, buildings from OpenStreetMap) placed so it lines
 * up with whatever bounds the map is currently showing. Needs no network during a demo.
 */
export function Basemap({
  bounds,
  attributionClassName = "bottom-1 right-1",
}: {
  bounds: MapBounds;
  attributionClassName?: string;
}) {
  const lngSpan = bounds.maxLng - bounds.minLng;
  const latSpan = bounds.maxLat - bounds.minLat;
  const style = {
    left: `${((BASEMAP_BOUNDS.minLng - bounds.minLng) / lngSpan) * 100}%`,
    top: `${((bounds.maxLat - BASEMAP_BOUNDS.maxLat) / latSpan) * 100}%`,
    width: `${((BASEMAP_BOUNDS.maxLng - BASEMAP_BOUNDS.minLng) / lngSpan) * 100}%`,
    height: `${((BASEMAP_BOUNDS.maxLat - BASEMAP_BOUNDS.minLat) / latSpan) * 100}%`,
  };
  return (
    <>
      <img
        src={`${import.meta.env.BASE_URL}maps/mission-area.svg`}
        alt=""
        aria-hidden
        draggable={false}
        className="map-basemap pointer-events-none absolute max-w-none select-none transition-all duration-500 ease-out"
        style={style}
      />
      <span
        className={`pointer-events-none absolute z-[1] ${attributionClassName} rounded-sm bg-card/80 px-1 text-xs text-muted-foreground`}
      >
        © OpenStreetMap contributors
      </span>
    </>
  );
}
