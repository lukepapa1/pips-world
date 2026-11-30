import * as THREE from "three";
import { validateBlueprint, type CreationsLibrary } from "@pips/shared";
import { makeBlueprintMesh } from "./render/blueprintMesh";

const started = new Set<string>();

function frame(object: THREE.Object3D, camera: THREE.PerspectiveCamera): void {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const fit = Math.max(size.x, size.y, size.z, 0.4);
  camera.position.set(center.x + fit, center.y + fit * 0.7, center.z + fit * 1.35);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

async function paintDesign(id: string, version: number, specUrl: string): Promise<void> {
  const response = await fetch(specUrl, { credentials: "same-origin" });
  if (!response.ok) {
    console.warn(`Creation thumbnail: could not read ${specUrl} (${response.status}).`);
    return;
  }
  const body = (await response.json()) as unknown;
  const checked = validateBlueprint(body);
  if ("error" in checked) {
    console.warn(`Creation thumbnail: ${id} v${version} is not a blueprint (${checked.error}). The text card stays.`);
    return;
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
  renderer.setSize(256, 256);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#f6f0e4");
  scene.add(new THREE.HemisphereLight("#fffaf3", "#8d7b68", 1.1));
  const sun = new THREE.DirectionalLight("#fff", 1.2);
  sun.position.set(3, 6, 4);
  scene.add(sun);
  const mesh = makeBlueprintMesh(checked.spec, "");
  scene.add(mesh);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
  frame(mesh, camera);
  renderer.render(scene, camera);
  const png = renderer.domElement.toDataURL("image/png");
  renderer.dispose();
  const saved = await fetch("/api/creation-thumb", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, version, png }),
  });
  if (!saved.ok) console.warn(`Creation thumbnail upload failed for ${id} v${version} (${saved.status}).`);
}

/** Design and mechanic drafts get a real picture from the browser. Other types already have a card or their own image. */
export function queueThumbnails(library: CreationsLibrary): void {
  for (const item of library.items) {
    if (item.type !== "design" && item.type !== "mechanic") continue;
    const version = item.versions.at(-1);
    if (!version?.thumbnailUrl || !version.thumbnailUrl.endsWith("_thumb.svg")) continue;
    const key = `${item.id}:${version.version}`;
    if (started.has(key)) continue;
    const json = version.files.find((file) => file.name.endsWith(".json"));
    if (!json) continue;
    const folder = version.thumbnailUrl.slice(0, version.thumbnailUrl.lastIndexOf("/") + 1);
    started.add(key);
    void paintDesign(item.id, version.version, `${folder}${encodeURIComponent(json.name)}`).catch((error: unknown) => {
      started.delete(key);
      const message = error instanceof Error ? error.message : "thumbnail render failed";
      console.warn(`Creation thumbnail retry queued: ${message}`);
    });
  }
}
