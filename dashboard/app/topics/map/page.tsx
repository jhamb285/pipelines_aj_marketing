import { Nav } from "../../../components/Nav";
import { MapView } from "./MapView";

export const dynamic = "force-dynamic";

export default function MapPage() {
  return (
    <>
      <Nav active="map" />
      <main className="px-3 py-3">
        <MapView />
      </main>
    </>
  );
}
