import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import type { Pictogram } from "@pips/shared";
import { pictogramSvg } from "../traitsIcons";

export type WorkTool = "brush" | "book" | "hammer" | "magnifier" | "notebook";

export type Pip = {
  group: THREE.Group;
  placeAt(point: THREE.Vector3, face: THREE.Vector3): void;
  walkTo(point: THREE.Vector3, face: THREE.Vector3, via?: THREE.Vector3[]): void;
  setPaused(paused: boolean): void;
  setVisible(visible: boolean): void;
  setChatting(chatting: boolean): void;
  aim(point: THREE.Vector3): void;
  setBubble(text: string | null): void;
  setMood(pictogram: Pictogram | null): void;
  setWork(label: string | null, tool: WorkTool | null, progress: number | null): void;
  sparkle(): void;
  update(dt: number, groundY?: number): void;
};

/** Soles sit this far above the group origin before the body is dropped. */
const SOLE = 0.14;

function softBlob(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not draw Pip's shadow.");
  const wash = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  wash.addColorStop(0, "rgba(28, 22, 16, 0.38)");
  wash.addColorStop(0.55, "rgba(28, 22, 16, 0.16)");
  wash.addColorStop(1, "rgba(28, 22, 16, 0)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createPip(): Pip {
  const root = new THREE.Group();
  root.name = "pip";
  const body = new THREE.Group();
  root.add(body);

  const skin = new THREE.MeshStandardMaterial({ color: "#f0c7a4", roughness: 0.62 });
  const coat = new THREE.MeshStandardMaterial({ color: "#2f6d78", roughness: 0.7 });
  const shirt = new THREE.MeshStandardMaterial({ color: "#f4efe4", roughness: 0.75 });
  const pants = new THREE.MeshStandardMaterial({ color: "#3c4a38", roughness: 0.85 });
  const scarfMat = new THREE.MeshStandardMaterial({ color: "#d4653e", roughness: 0.65 });
  const shoe = new THREE.MeshStandardMaterial({ color: "#3a2a22", roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: "#241c18", roughness: 0.4 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.22, 4, 10), coat);
  torso.position.y = 0.52;
  torso.castShadow = true;
  body.add(torso);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), shirt);
  belly.position.set(0, 0.46, 0.12);
  body.add(belly);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), skin);
  head.position.y = 0.86;
  head.castShadow = true;
  body.add(head);

  const beanie = new THREE.Mesh(
    new THREE.SphereGeometry(0.162, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    scarfMat,
  );
  beanie.position.y = 0.9;
  beanie.castShadow = true;
  body.add(beanie);

  const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.16), scarfMat);
  scarf.position.set(0, 0.72, 0.04);
  body.add(scarf);

  const eyeGeo = new THREE.SphereGeometry(0.026, 8, 8);
  const eyeL = new THREE.Mesh(eyeGeo, dark);
  eyeL.position.set(-0.055, 0.88, 0.13);
  const eyeR = new THREE.Mesh(eyeGeo, dark);
  eyeR.position.set(0.055, 0.88, 0.13);
  body.add(eyeL, eyeR);

  function limb(x: number, material: THREE.Material): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.42, 0);
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.16, 3, 6), material);
    mesh.position.y = -0.14;
    mesh.castShadow = true;
    pivot.add(mesh);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.11), shoe);
    foot.position.set(0, -0.26, 0.02);
    foot.castShadow = true;
    pivot.add(foot);
    body.add(pivot);
    return pivot;
  }

  function arm(x: number): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.66, 0);
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.14, 3, 6), coat);
    mesh.position.y = -0.12;
    mesh.castShadow = true;
    pivot.add(mesh);
    body.add(pivot);
    return pivot;
  }

  const legL = limb(-0.08, pants);
  const legR = limb(0.08, pants);
  const armL = arm(-0.2);
  const armR = arm(0.2);

  const shadowMat = new THREE.MeshBasicMaterial({
    map: softBlob(),
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  shadow.renderOrder = 2;
  root.add(shadow);

  const wood = new THREE.MeshStandardMaterial({ color: "#6b4630", roughness: 0.7 });
  const toolMat = new THREE.MeshStandardMaterial({ color: "#c6a15b", roughness: 0.45 });
  const paperMat = new THREE.MeshStandardMaterial({ color: "#fffaf3", roughness: 0.8 });
  const tools = new THREE.Group();
  tools.position.set(0, -0.28, 0.08);
  armR.add(tools);
  function toolMesh(name: WorkTool, mesh: THREE.Mesh): void {
    mesh.name = name;
    mesh.visible = false;
    mesh.castShadow = true;
    tools.add(mesh);
  }
  const brush = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), wood);
  brush.rotation.z = 0.8;
  toolMesh("brush", brush);
  const book = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.16), paperMat);
  toolMesh("book", book);
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.04), toolMat);
  hammer.position.y = 0.08;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), wood);
  hammer.add(handle);
  handle.position.y = -0.08;
  toolMesh("hammer", hammer);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.05, 10), new THREE.MeshStandardMaterial({ color: "#b7d4ea", roughness: 0.2, metalness: 0.1 }));
  toolMesh("magnifier", glass);
  const notebook = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.14), paperMat);
  toolMesh("notebook", notebook);

  const canvasMat = new THREE.MeshStandardMaterial({ color: "#fffaf3", roughness: 0.85 });
  const canvas = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), canvasMat);
  canvas.position.set(0.28, 0.62, 0.22);
  canvas.rotation.y = -0.4;
  canvas.visible = false;
  canvas.castShadow = true;
  root.add(canvas);

  const paint = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.26),
    new THREE.MeshStandardMaterial({ color: "#2f6b4f", roughness: 0.7 }),
  );
  paint.position.z = 0.01;
  paint.scale.x = 0.05;
  canvas.add(paint);

  const ringEl = document.createElement("div");
  ringEl.className = "pip-progress";
  ringEl.hidden = true;
  const ring = new CSS2DObject(ringEl);
  ring.position.set(0.34, 1.45, 0);
  root.add(ring);

  const sparkGeo = new THREE.BufferGeometry();
  const sparkCount = 10;
  const sparkPos = new Float32Array(sparkCount * 3);
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
  const spark = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: "#f3ddb0", size: 0.08, transparent: true }));
  spark.visible = false;
  spark.position.y = 0.9;
  root.add(spark);
  let sparkAge = 1;

  const tag = document.createElement("div");
  tag.className = "sign pip-sign";
  tag.textContent = "Pip";
  const label = new CSS2DObject(tag);
  label.center.set(0.5, 1);
  label.position.set(0, 1.85, 0);
  root.add(label);

  const bubbleEl = document.createElement("div");
  bubbleEl.className = "sign pip-bubble";
  bubbleEl.hidden = true;
  const bubble = new CSS2DObject(bubbleEl);
  bubble.center.set(0.5, 1);
  bubble.position.set(0, 1.72, 0);
  root.add(bubble);

  const moodEl = document.createElement("div");
  moodEl.className = "pip-mood";
  moodEl.hidden = true;
  const mood = new CSS2DObject(moodEl);
  mood.center.set(0.5, 1);
  mood.position.set(0, 2.18, 0);
  root.add(mood);

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const facePoint = new THREE.Vector3();
  let t = 1;
  let paused = false;
  let chatting = false;
  const look = new THREE.Vector3();
  let age = 0;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function faceToward(point: THREE.Vector3): void {
    const dx = point.x - root.position.x;
    const dz = point.z - root.position.z;
    if (dx * dx + dz * dz < 0.0001) return;
    root.rotation.y = Math.atan2(dx, dz);
  }

  function settle(): void {
    faceToward(facePoint);
    legL.rotation.x = 0;
    legR.rotation.x = 0;
    armL.rotation.x = 0;
    armR.rotation.x = 0;
    body.position.y = -SOLE;
    body.rotation.z = 0;
    body.rotation.x = 0;
    head.position.y = 0.86;
    shadow.scale.setScalar(1);
    shadowMat.opacity = 1;
  }

  function bob(phase: number, lift: number): void {
    const swing = Math.sin(phase) * 0.52;
    legL.rotation.x = swing;
    legR.rotation.x = -swing;
    armL.rotation.x = -swing * 0.48;
    armR.rotation.x = swing * 0.48;
    body.position.y = -SOLE + lift;
    body.rotation.z = Math.sin(phase) * 0.04;
    body.rotation.x = 0.05;
    head.position.y = 0.86 + lift * 0.35;
    const weight = lift / 0.05;
    shadow.scale.setScalar(1 - weight * 0.16);
    shadowMat.opacity = 1 - weight * 0.2;
  }

  const via: THREE.Vector3[] = [];
  const dest = new THREE.Vector3(Number.NaN, 0, 0);
  let leg = 0;
  let legSeconds = 2.3;
  let smoothed = 0;
  let snapGround = true;
  let working = false;

  function beginLeg(): void {
    const point = via[leg];
    if (!point) {
      t = 1;
      settle();
      return;
    }
    if (root.position.distanceToSquared(point) < 0.01) {
      leg += 1;
      beginLeg();
      return;
    }
    from.copy(root.position);
    to.copy(point);
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    legSeconds = Math.max(0.45, distance / 2.2);
    t = 0;
  }

  return {
    group: root,
    placeAt(point, face) {
      dest.copy(point);
      via.length = 0;
      leg = 0;
      from.copy(point);
      to.copy(point);
      facePoint.copy(face);
      root.position.copy(point);
      smoothed = point.y;
      snapGround = true;
      t = 1;
      settle();
    },
    walkTo(point, face, stops = []) {
      facePoint.copy(face);
      if (Number.isFinite(dest.x) && dest.distanceToSquared(point) < 0.04) {
        if (t < 1 || leg < via.length) return;
        settle();
        return;
      }
      dest.copy(point);
      via.length = 0;
      for (const stop of stops) via.push(stop.clone());
      via.push(point.clone());
      leg = 0;
      if (reduceMotion) {
        this.placeAt(point, face);
        return;
      }
      beginLeg();
    },
    setPaused(next) {
      paused = next;
    },
    setVisible(next: boolean) {
      root.visible = next;
    },
    setChatting(next) {
      chatting = next;
    },
    aim(point) {
      look.copy(point);
    },
    setBubble(text) {
      bubbleEl.hidden = !text;
      bubbleEl.textContent = text ?? "";
    },
    setMood(pictogram) {
      moodEl.hidden = !pictogram;
      moodEl.innerHTML = pictogram ? pictogramSvg(pictogram) : "";
    },
    setWork(label, tool, progress) {
      bubbleEl.hidden = !label;
      bubbleEl.textContent = label ?? "";
      working = Boolean(tool);
      for (const child of tools.children) child.visible = child.name === tool;
      canvas.visible = tool === "brush";
      if (tool === "brush") paint.scale.x = 0.08 + Math.max(0, Math.min(1, progress ?? 0)) * 0.92;
      if (progress === null || progress === undefined) ringEl.hidden = true;
      else {
        ringEl.hidden = false;
        const turn = Math.round(Math.max(0, Math.min(1, progress)) * 360);
        ringEl.style.background = `conic-gradient(#2f6b4f ${turn}deg, rgba(42, 36, 28, 0.18) 0deg)`;
      }
    },
    sparkle() {
      sparkAge = 0;
      spark.visible = true;
      for (let index = 0; index < sparkCount; index += 1) {
        sparkPos[index * 3] = (index - sparkCount / 2) * 0.05;
        sparkPos[index * 3 + 1] = 0;
        sparkPos[index * 3 + 2] = 0;
      }
      sparkGeo.attributes.position.needsUpdate = true;
    },
    update(dt, groundY = root.position.y) {
      age += dt;
      if (sparkAge < 1) {
        sparkAge = Math.min(1, sparkAge + dt / 1.1);
        for (let index = 0; index < sparkCount; index += 1) {
          sparkPos[index * 3 + 1] = sparkAge * 0.8;
          sparkPos[index * 3] = Math.sin(index + sparkAge * 6) * 0.2;
        }
        sparkGeo.attributes.position.needsUpdate = true;
        const material = spark.material;
        if (material instanceof THREE.PointsMaterial) material.opacity = 1 - sparkAge;
        if (sparkAge >= 1) spark.visible = false;
      }
      if (snapGround) {
        smoothed = groundY;
        snapGround = false;
      } else {
        smoothed += (groundY - smoothed) * (1 - Math.exp(-dt * 10));
      }
      root.position.y = smoothed;
      if (t < 1 && !paused) {
        t = Math.min(1, t + dt / legSeconds);
        const eased = t * t * (3 - 2 * t);
        root.position.x = from.x + (to.x - from.x) * eased;
        root.position.z = from.z + (to.z - from.z) * eased;
        faceToward(to);
        if (!reduceMotion) {
          const phase = t * Math.PI * 6;
          bob(phase, Math.abs(Math.sin(phase)) * 0.05);
        }
        if (t >= 1) {
          leg += 1;
          if (leg < via.length) beginLeg();
          else settle();
        }
        return;
      }
      if (chatting) faceToward(look);
      if (paused || reduceMotion) return;
      const idle = (Math.sin(age * 1.7) + 1) * 0.008;
      body.position.y = -SOLE + idle;
      if (working && !reduceMotion) {
        armR.rotation.x = Math.sin(age * 3.2) * 0.55;
        armL.rotation.x = Math.sin(age * 3.2 + 0.4) * 0.15;
      }
      head.position.y = 0.86 + idle * 0.4;
      shadow.scale.setScalar(1 - idle * 1.2);
      shadowMat.opacity = 1;
    },
  };
}
