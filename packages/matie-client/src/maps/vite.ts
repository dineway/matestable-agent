import { getVersion, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "./markers.css";
setWorkerUrl(`/vendor/matie-maplibre/${getVersion()}/maplibre-gl-worker.mjs`);
export const loadMapRuntime = () => import("maplibre-gl");
