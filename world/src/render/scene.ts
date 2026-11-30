import * as THREE from "three";
import { MOUSE, TOUCH } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { clampToWorld, fromTemplate, sampleLand, type BuildingId, type Pictogram } from "@pips/shared";
import { makeBuildingMesh, setCutaway, setWindowsGlow } from "./buildingMesh";
import type { ClientState } from "../state";
import { getState } from "../state";
import { pendingRequestCount, unreadDiaryCount } from "../state";
import { createAtmosphere } from "./atmosphere";
import { createLife } from "./life";
import { createSeasonFx } from "./seasonFx";
import { createPip } from "./pip";
import { loadQuality, saveQuality, type Quality } from "./quality";
import { actionOf, createVillage, type WorldAction } from "./village";
import { createTerrain } from "./terrain";
import { createMechanicMarkers } from "./mechanicMarkers";
import { notePip } from "../plotMap";

export type SceneHandle = {
  sync(state: ClientState): void;
  setChat(open: boolean, reply: string | null): void;
  setMood(pictogram: Pictogram | null): void;
  frameBuilding(id: BuildingId): void;
  dispose(): void;
};

export function mountScene(
  container: HTMLElement,
  onAction: (action: WorldAction | "chat" | "pip") => void,
): SceneHandle {
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 520);
  camera.position.set(13, 15, 15);

  let quality = loadQuality();
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.replaceChildren(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.style.position = "absolute";
  labels.domElement.style.inset = "0";
  labels.domElement.style.pointerEvents = "none";
  container.append(labels.domElement);

  const atmosphere = createAtmosphere(scene, renderer);
  atmosphere.setQuality(quality);
  const village = createVillage(scene, quality);
  const terrain = createTerrain(scene);
  const life = createLife(scene);
  life.setQuality(quality);
  const seasonFx = createSeasonFx(scene, quality);
  seasonFx.setQuality(quality);
  const pip = createPip();
  scene.add(pip.group);
  const mechanicMarkers = createMechanicMarkers(scene);

  const qualityButton = document.getElementById("quality");
  function applyQuality(next: Quality): void {
    quality = next;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, next === "high" ? 2 : 1));
    atmosphere.setQuality(next);
    village.setQuality(next);
    life.setQuality(next);
    seasonFx.setQuality(next);
    if (qualityButton) {
      qualityButton.textContent = next === "high" ? "Graphics: high" : "Graphics: low";
      qualityButton.setAttribute("aria-pressed", next === "high" ? "true" : "false");
      qualityButton.setAttribute("aria-label", `Graphics quality: ${next}`);
    }
    resize();
  }
  const onQuality = () => {
    const next = quality === "high" ? "low" : "high";
    saveQuality(next);
    applyQuality(next);
  };
  qualityButton?.addEventListener("click", onQuality);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.2, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 8;
  controls.maxDistance = 64;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = Math.PI / 2.15;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.85;
  // Two-finger gestures dolly (pinch zoom). Pan stays off, so the second finger only zooms.
  controls.mouseButtons = {
    LEFT: MOUSE.ROTATE,
    MIDDLE: MOUSE.DOLLY,
    RIGHT: MOUSE.ROTATE,
  };
  controls.touches = {
    ONE: TOUCH.ROTATE,
    TWO: TOUCH.DOLLY_PAN,
  };
  controls.update();
  let framed = false;
  applyQuality(quality);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let moved = false;
  let tracking = false;
  let pointers = 0;
  const tapCam = new THREE.Vector3();
  const tapTarget = new THREE.Vector3();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const groundHit = new THREE.Vector3();

  function frameCamera(aspect: number): void {
    if (aspect < 0.75) {
      camera.fov = 50;
      camera.position.set(20, 33, 24);
      controls.minDistance = 5;
      controls.maxDistance = 64;
    } else if (aspect < 0.85) {
      camera.fov = 48;
      camera.position.set(14, 24, 16);
      controls.minDistance = 5;
      controls.maxDistance = 64;
    } else {
      camera.fov = 40;
      camera.position.set(14, 13, 16);
      controls.minDistance = 4;
      controls.maxDistance = 64;
    }
    controls.target.set(0, 0.2, 0);
    camera.updateProjectionMatrix();
    controls.update();
  }

  function resize(): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;
    camera.aspect = width / height;
    if (!framed) {
      frameCamera(width / height);
      framed = true;
    }
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 2 : 1));
    renderer.setSize(width, height, false);
    labels.setSize(width, height);
  }

  function setPointer(event: PointerEvent): void {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  let chatting = false;
  const chatCam = new THREE.Vector3();
  const chatTarget = new THREE.Vector3();
  let chatFramed = false;

  function framePip(): void {
    const pipPos = new THREE.Vector3();
    pip.group.getWorldPosition(pipPos);
    const offset = camera.position.clone().sub(controls.target);
    if (offset.lengthSq() < 1) offset.set(6, 8, 8);
    offset.y = Math.max(6, offset.y);
    const narrow = camera.aspect < 0.9;
    offset.setLength(narrow ? 12 : 9);
    controls.target.set(pipPos.x, narrow ? -1.1 : 0.7, pipPos.z);
    camera.position.set(pipPos.x, 0.9, pipPos.z).add(offset);
    controls.update();
  }

  function hitAction(event: PointerEvent): WorldAction | "chat" | "pip" | null {
    setPointer(event);
    raycaster.setFromCamera(pointer, camera);
    const pipHit = raycaster.intersectObject(pip.group, true);
    if (pipHit.length > 0) return "pip";
    const hits = raycaster.intersectObjects(village.pickables, true);
    for (const hit of hits) {
      const action = actionOf(hit.object);
      if (action) return action;
    }
    return null;
  }

  const onDown = (event: PointerEvent) => {
    pointers += 1;
    if (pointers > 1) {
      moved = true;
      return;
    }
    tracking = true;
    moved = false;
    downX = event.clientX;
    downY = event.clientY;
    tapCam.copy(camera.position);
    tapTarget.copy(controls.target);
  };
  const onMove = (event: PointerEvent) => {
    if (tracking && Math.hypot(event.clientX - downX, event.clientY - downY) > 8) moved = true;
    if (event.target !== renderer.domElement) return;
    renderer.domElement.style.cursor = hitAction(event) ? "pointer" : "";
  };
  const onUp = (event: PointerEvent) => {
    pointers = Math.max(0, pointers - 1);
    if (pointers > 0) return;
    if (!tracking) return;
    tracking = false;
    if (!moved) {
      camera.position.copy(tapCam);
      controls.target.copy(tapTarget);
      controls.update();
    } else {
      return;
    }
    const action = hitAction(event);
    if (action && typeof action === "object" && action.kind === "creation") {
      onAction(action);
      return;
    }
    if (action && typeof action === "object" && action.kind === "enter") {
      enterBuilding(action.id);
      return;
    }
    if (entered) {
      leaveBuilding();
      return;
    }
    if (!action) {
      setPointer(event);
      raycaster.setFromCamera(pointer, camera);
      if (raycaster.ray.intersectPlane(groundPlane, groundHit)) glideToGround(groundHit.clone());
      return;
    }
    onAction(action);
  };
  const onContext = (event: Event) => event.preventDefault();

  renderer.domElement.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("contextmenu", onContext);

  const observer = new ResizeObserver(() => resize());
  observer.observe(container);
  resize();

  const clock = new THREE.Clock();
  let frame = 0;
  let lastPlace: BuildingId | null = null;
  let goal: BuildingId | null = null;
  let homeGoal: BuildingId | null = null;
  let carryUntil = 0;
  let carrying = false;
  const seenFinished = new Set<string>();
  let primedFinished = false;

  const leaveButton = document.getElementById("leave-building");
  const findButton = document.getElementById("find-pip");
  let entered: string | null = null;
  const savedCam = new THREE.Vector3();
  const savedTarget = new THREE.Vector3();
  let savedMin = 3.5;
  let savedMax = 28;
  let savedNear = camera.near;
  let savedFov = camera.fov;
  let savedPolarMin = controls.minPolarAngle;
  let savedPolarMax = controls.maxPolarAngle;
  let doorFade = 0;
  let doorWatch: BuildingId | null = null;
  type Glide = {
    fromCam: THREE.Vector3;
    toCam: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    start: number;
    duration: number;
    then?: () => void;
  };
  let glide: Glide | null = null;
  let glideHold = false;

  function motionMs(ms: number): number {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
  }

  function startGlide(cam: THREE.Vector3, target: THREE.Vector3, ms: number, then?: () => void): void {
    const duration = motionMs(ms);
    if (duration <= 0) {
      glide = null;
      controls.enabled = true;
      camera.position.copy(cam);
      controls.target.copy(target);
      controls.update();
      then?.();
      return;
    }
    glideHold = false;
    glide = {
      fromCam: camera.position.clone(),
      toCam: cam.clone(),
      fromTarget: controls.target.clone(),
      toTarget: target.clone(),
      start: performance.now(),
      duration,
      then,
    };
    controls.enabled = false;
  }

  function stepGlide(): void {
    if (!glide || glideHold) return;
    const t = Math.min(1, (performance.now() - glide.start) / glide.duration);
    const eased = 1 - (1 - t) ** 3;
    camera.position.lerpVectors(glide.fromCam, glide.toCam, eased);
    controls.target.lerpVectors(glide.fromTarget, glide.toTarget, eased);
    controls.update();
    if (t < 1) return;
    const done = glide.then;
    glide = null;
    controls.enabled = true;
    done?.();
  }

  function glideToGround(point: THREE.Vector3): void {
    const clamped = clampToWorld(point.x, point.z);
    const target = new THREE.Vector3(clamped.x, 0.4, clamped.z);
    const offset = camera.position.clone().sub(controls.target);
    if (offset.length() < 2) offset.set(8, 10, 10);
    startGlide(target.clone().add(offset), target, 400);
  }

  function enterBuilding(id: string, snap = false): void {
    const view = village.interiorView(id);
    if (!view) return;
    if (!entered) {
      savedCam.copy(camera.position);
      savedTarget.copy(controls.target);
      savedMin = controls.minDistance;
      savedMax = controls.maxDistance;
      savedNear = camera.near;
      savedFov = camera.fov;
      savedPolarMin = controls.minPolarAngle;
      savedPolarMax = controls.maxPolarAngle;
    }
    entered = id;
    if (leaveButton) leaveButton.hidden = false;
    camera.near = 0.04;
    camera.fov = 52;
    camera.updateProjectionMatrix();
    controls.minDistance = 1.15;
    controls.maxDistance = 9;
    controls.minPolarAngle = 0.42;
    controls.maxPolarAngle = Math.PI / 2 - 0.12;
    village.setEntered(id);
    village.aimInterior(camera);
    startGlide(view.position, view.target, snap ? 0 : 200, () => village.aimInterior(camera));
  }

  function finishLeave(): void {
    entered = null;
    if (leaveButton) leaveButton.hidden = true;
    controls.minDistance = savedMin;
    controls.maxDistance = savedMax;
    controls.minPolarAngle = savedPolarMin;
    controls.maxPolarAngle = savedPolarMax;
    camera.near = savedNear;
    camera.fov = savedFov;
    camera.updateProjectionMatrix();
    village.setEntered(null);
    controls.enabled = true;
    controls.update();
  }

  function leaveBuilding(snap = false): void {
    if (!entered) return;
    controls.minDistance = 0.5;
    controls.maxDistance = 90;
    startGlide(savedCam.clone(), savedTarget.clone(), snap ? 0 : 200, finishLeave);
  }

  function findPip(): void {
    glide = null;
    if (entered) {
      entered = null;
      if (leaveButton) leaveButton.hidden = true;
      controls.minDistance = savedMin;
      controls.maxDistance = savedMax;
      controls.minPolarAngle = savedPolarMin;
      controls.maxPolarAngle = savedPolarMax;
      camera.near = savedNear;
      camera.fov = savedFov;
      camera.updateProjectionMatrix();
      village.setEntered(null);
    }
    controls.enabled = true;
    framePip();
  }

  const onLeave = () => leaveBuilding();
  const onFind = () => findPip();
  leaveButton?.addEventListener("click", onLeave);
  findButton?.addEventListener("click", onFind);

  function sendPip(id: BuildingId, jump: boolean): void {
    const spot = village.stands[id];
    if (!spot) return;
    if (jump) {
      pip.placeAt(spot.inside, spot.door);
      lastPlace = id;
      goal = id;
      return;
    }
    if (goal === id) {
      pip.walkTo(spot.inside, spot.door, [spot.stand]);
      return;
    }
    const stops = village.route(lastPlace, id);
    pip.walkTo(spot.inside, spot.door, [...stops, spot.stand]);
    lastPlace = id;
    goal = id;
    doorWatch = id;
  }

  const loop = () => {
    frame = requestAnimationFrame(loop);
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;
    atmosphere.update(dt);
    village.setNight(atmosphere.night);
    village.setSeason(atmosphere.look.weights);
    seasonFx.update(elapsed, dt, atmosphere.look);
    village.update(elapsed);
    if (entered) village.aimInterior(camera);
    stepGlide();
    if (doorWatch && goal) {
      const door = village.stands[goal]?.stand;
      if (door && pip.group.position.distanceTo(door) < 0.7) {
        doorWatch = null;
        doorFade = 0.45;
      }
    }
    if (doorFade > 0) {
      doorFade = Math.max(0, doorFade - dt);
      pip.group.visible = doorFade < 0.2;
    } else if (!pip.group.visible) {
      pip.group.visible = true;
    }
    const insideSpot = goal ? village.stands[goal]?.inside : null;
    const arrived = Boolean(goal && insideSpot && pip.group.position.distanceTo(insideSpot) < 0.85);
    village.setOccupied(arrived ? goal : null, entered === goal && arrived);
    village.dressLabels(camera);
    life.update(elapsed);
    const now = performance.now();
    if (carryUntil > now) {
      if (!carrying) {
        carrying = true;
        goal = null;
        sendPip("gallery", false);
      }
    } else if (carrying) {
      carrying = false;
      goal = null;
      if (homeGoal) sendPip(homeGoal, false);
    }
    if (chatting) pip.aim(camera.position);
    pip.update(dt);
    const pipAt = new THREE.Vector3();
    pip.group.getWorldPosition(pipAt);
    const world = getState().world;
    terrain.update(camera, quality, world?.season ?? "summer", world?.period ?? "afternoon", elapsed);
    notePip(pipAt.x, pipAt.z);
    controls.update();
    renderer.render(scene, camera);
    labels.render(scene, camera);
  };
  loop();

  function setBadge(badge: HTMLElement, count: number): void {
    badge.hidden = count <= 0;
    badge.textContent = count > 9 ? "9+" : String(count);
  }

  function frameBuilding(id: BuildingId): void {
    const pose = village.frontView(id);
    controls.minDistance = 3.5;
    controls.target.copy(pose.target);
    camera.position.copy(pose.position);
    controls.update();
    village.setFocus(id);
    village.dressLabels(camera);
  }

  function showShot(angle: "village" | "studio" | "gallery" | "expand", time: "dawn" | "noon" | "night"): void {
    const hours = time === "dawn" ? 6.15 : time === "night" ? 21.6 : 13;
    atmosphere.holdHours(hours);
    framed = true;
    controls.minDistance = 3;
    controls.maxDistance = 80;
    if (angle === "expand") {
      camera.position.set(4, 14, 4);
      controls.target.set(18, 0.6, 18);
    } else if (angle === "village") {
      camera.position.set(9.2, 8.2, 11.6);
      controls.target.set(-0.4, 0.8, -1.4);
    } else {
      const pose = village.frontView(angle === "studio" ? "workshop" : "gallery");
      camera.position.copy(pose.position);
      controls.target.copy(pose.target);
    }
    camera.updateProjectionMatrix();
    controls.update();
    village.dressLabels(camera);
  }

  if (new URLSearchParams(location.search).has("shot")) {
    const ui = document.getElementById("ui");
    if (ui) ui.style.display = "none";
    const shot = {
      show: showShot,
      showBuilding(id: BuildingId, time: "dawn" | "noon" | "night", view: "out" | "in") {
        const designed = scene.getObjectByName("designed-barn");
        if (designed) designed.visible = false;
        showShot(id === "workshop" ? "studio" : id === "gallery" ? "gallery" : "village", time);
        if (view === "out") {
          leaveBuilding(true);
          frameBuilding(id);
          return;
        }
        enterBuilding(id, true);
      },
      orbit(yaw: number) {
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        camera.position.copy(controls.target).add(offset);
        controls.update();
        if (entered) village.aimInterior(camera);
      },
      gliding() {
        return glide !== null;
      },
      sample(amount: number) {
        if (!glide) return;
        const clamped = Math.min(1, Math.max(0, amount));
        const eased = 1 - (1 - clamped) ** 3;
        camera.position.lerpVectors(glide.fromCam, glide.toCam, eased);
        controls.target.lerpVectors(glide.fromTarget, glide.toTarget, eased);
        controls.update();
        if (entered) village.aimInterior(camera);
        glideHold = clamped < 1;
        if (clamped < 1) return;
        const done = glide.then;
        glide = null;
        controls.enabled = true;
        done?.();
      },
      leave() {
        leaveBuilding();
      },
      enter(id: BuildingId) {
        enterBuilding(id, false);
      },
      occupy(id: BuildingId) {
        sendPip(id, true);
        village.setOccupied(id, false);
      },
      showDesigned(time: "dawn" | "noon" | "night", view: "out" | "in") {
        showShot("village", time);
        leaveBuilding(true);
        let mesh = scene.getObjectByName("designed-barn");
        if (!mesh) {
          const made = fromTemplate("barn", { wall_colour: "#c4a574", roof_colour: "#6d4034", roof_style: "gable", window_count: 4, door_side: "front", chimney: true, size: 1 }, undefined, "Barn");
          mesh = makeBuildingMesh(made.spec);
          mesh.name = "designed-barn";
          scene.add(mesh);
        }
        mesh.position.set(0, 0, 0);
        mesh.rotation.y = 0.4;
        mesh.updateMatrixWorld(true);
        for (const id of ["home", "library", "workshop", "gallery", "mailbox"] as BuildingId[]) {
          const host = scene.getObjectByName(id);
          if (host) host.visible = false;
        }
        setWindowsGlow(mesh, time === "night" ? 1 : time === "dawn" ? 0.35 : 0);
        if (view === "in") {
          const depth = typeof mesh.userData.spec?.footprint?.depth === "number" ? mesh.userData.spec.footprint.depth : 3.4;
          camera.position.copy(mesh.localToWorld(new THREE.Vector3(0.35, 1.7, depth / 2 + 1.6)));
          controls.target.copy(mesh.localToWorld(new THREE.Vector3(0, 1.05, 0)));
          controls.update();
          setCutaway(mesh, true, camera.position);
        } else {
          setCutaway(mesh, false);
          camera.position.copy(mesh.localToWorld(new THREE.Vector3(2.4, 2.6, 6.8)));
          controls.target.copy(mesh.localToWorld(new THREE.Vector3(0, 1.2, 0)));
          controls.update();
        }
      },
      setMechanics(markers: { id: string; kind: "station" | "spawn" | "creature" | "job"; x: number; z: number; icon: string; label: string; tint: string }[]) {
        mechanicMarkers.sync(markers);
        const station = markers.find((marker) => marker.kind === "station") ?? markers[0];
        if (!station) return;
        controls.target.set(station.x, 0.2, station.z);
        camera.position.set(station.x + 2.4, 1.8, station.z + 2.8);
        controls.update();
      },
    };
    Object.assign(window, { __pipShot: shot });
  }

  return {
    frameBuilding,
    setMood(pictogram) {
      pip.setMood(pictogram);
    },
    setChat(open, reply) {
      chatting = open;
      pip.setChatting(open);
      pip.setBubble(open ? reply : null);
      if (open && !chatFramed) {
        chatCam.copy(camera.position);
        chatTarget.copy(controls.target);
        chatFramed = true;
        framePip();
      } else if (!open && chatFramed) {
        camera.position.copy(chatCam);
        controls.target.copy(chatTarget);
        chatFramed = false;
        controls.update();
      }
    },
    sync(state) {
      setBadge(village.diaryBadge, unreadDiaryCount(state));
      setBadge(village.mailboxBadge, pendingRequestCount(state));
      pip.setPaused(state.paused);
      village.setBrowsing(state.browsing !== null);
      village.syncObjects(state.objects, state.blueprints, state.paths);
      const season = state.world?.season;
      const roomSeason = season === "spring" || season === "summer" || season === "autumn" || season === "winter" ? season : "summer";
      const plan = state.growth?.plans.find((item) => item.ticksDone < item.plannedTicks) ?? state.growth?.plans[0];
      village.syncCreations(state.creations?.items ?? [], state.growth?.topicsThisWeek ?? [], state.displays, {
        plan: plan?.topic ?? "",
        requests: state.requests.map((request) => ({ title: request.title, waiting: request.status === "waiting" })),
        season: roomSeason,
      });
      terrain.sync(state.land);
      mechanicMarkers.sync(state.mechanics.markers);
      if (state.world) atmosphere.setWorld(state.world);
      if (!primedFinished) {
        for (const event of state.events) {
          if (event.kind === "creation_finished") seenFinished.add(event.id);
        }
        primedFinished = true;
      } else {
        for (const event of state.events) {
          if (event.kind !== "creation_finished" || seenFinished.has(event.id)) continue;
          seenFinished.add(event.id);
          carryUntil = performance.now() + 4800;
        }
      }
      if (state.placement === "none") return;
      const away = Math.hypot(state.land.x, state.land.z) > 8 || (state.land.journey?.status === "traveling");
      if (away) {
        const height = sampleLand(state.land.x, state.land.z).height;
        const point = new THREE.Vector3(state.land.x, height, state.land.z);
        const face = point.clone().add(new THREE.Vector3(0, 0, 1));
        goal = null;
        if (state.placement === "jump") pip.placeAt(point, face);
        else pip.walkTo(point, face);
        return;
      }
      if (state.wander) {
        const point = new THREE.Vector3(state.wander.x, 0, state.wander.z);
        const face = new THREE.Vector3(state.wander.x, 0, state.wander.z + 1);
        goal = null;
        if (state.placement === "jump") pip.placeAt(point, face);
        else pip.walkTo(point, face);
        return;
      }
      if (!state.pipAt) return;
      homeGoal = state.pipAt;
      if (carrying) return;
      sendPip(state.pipAt, state.placement === "jump");
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("contextmenu", onContext);
      qualityButton?.removeEventListener("click", onQuality);
      leaveButton?.removeEventListener("click", onLeave);
      findButton?.removeEventListener("click", onFind);
      controls.dispose();
      renderer.dispose();
    },
  };
}
