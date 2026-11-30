import * as THREE from "three";
import type { MechanicMarker } from "@pips/shared";

export type MechanicMarkers = {
  sync(markers: MechanicMarker[]): void;
};

export function createMechanicMarkers(scene: THREE.Scene): MechanicMarkers {
  const group = new THREE.Group();
  group.name = "mechanic-markers";
  scene.add(group);
  const meshes = new Map<string, THREE.Mesh>();
  const materials = new Map<string, THREE.MeshStandardMaterial>();

  function material(tint: string): THREE.MeshStandardMaterial {
    const found = materials.get(tint);
    if (found) return found;
    const made = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.72, flatShading: true });
    materials.set(tint, made);
    return made;
  }

  function meshFor(marker: MechanicMarker): THREE.Mesh {
    const mat = material(marker.tint);
    if (marker.kind === "station") {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 0.46), mat);
      mesh.position.y = 0.08;
      return mesh;
    }
    if (marker.kind === "creature") {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 5), mat);
      mesh.position.y = 0.1;
      return mesh;
    }
    if (marker.kind === "job") {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mat);
      mesh.position.y = 0.28;
      return mesh;
    }
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat);
    mesh.position.y = 0.08;
    return mesh;
  }

  return {
    sync(markers: MechanicMarker[]) {
      const seen = new Set<string>();
      for (const marker of markers) {
        seen.add(marker.id);
        let mesh = meshes.get(marker.id);
        if (!mesh) {
          mesh = meshFor(marker);
          mesh.name = marker.id;
          meshes.set(marker.id, mesh);
          group.add(mesh);
        }
        mesh.position.x = marker.x;
        mesh.position.z = marker.z;
      }
      for (const [id, mesh] of meshes) {
        if (seen.has(id)) continue;
        group.remove(mesh);
        mesh.geometry.dispose();
        meshes.delete(id);
      }
      group.visible = markers.length > 0;
    },
  };
}
