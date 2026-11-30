"use client";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Persona } from "@/features/mock-interview/schemas/types";
import type { Agent } from "@/features/mock-interview/hooks/useInterview";
import { OfficeBackdrop, OfficeChair, StudioLights } from "./AvatarParts";

/**
 * The interviewer: a rigged, clothed Ready Player Me style character seated in an office chair in front of a softly blurred
 * office. Everything that moves is driven by state:
 *  - speaking: real-time analysis of the audio that is actually playing drives the mouth (morph targets when the model has
 *    them, otherwise a soft mouth shape plus head and jaw-line motion) and gentle gestures
 *  - blinking, breathing, head and eye movement: procedural
 *  - listening / thinking / speaking: different posture, gaze and nods
 * It is a synthetic character, not a real person.
 */

export interface AvatarProps {
  persona: Pick<Persona, "attire" | "room"> & { gender?: "male" | "female"; avatarUrl?: string };
  agent: Agent;
  analyser: AnalyserNode | null;
  fallbackEnergy: MutableRefObject<number>;
  onStatus?: (s: "loading" | "ready" | "failed") => void;
  compact?: boolean;
}

const MALE_MODEL = "/ready_player_me_male_avatar__vrchatgame.glb";
const FEMALE_MODEL = "/ready_player_me_female_avatar__vrchatgame.glb";
/** The persona's own model, else one matching its gender. */
const modelFor = (p: AvatarProps["persona"]) => p.avatarUrl ?? (p.gender === "female" ? FEMALE_MODEL : MALE_MODEL);

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

class Boundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** False while the tab is hidden: the room stops rendering frames nobody can see. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== "hidden");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

export function Avatar3D(props: AvatarProps) {
  const [ok, setOk] = useState(true);
  const visible = useTabVisible();
  useEffect(() => {
    if (!webglAvailable()) {
      setOk(false);
      props.onStatus?.("failed");
    } else props.onStatus?.("loading");
  }, []);
  if (!ok) return null;
  return (
    <Boundary
      onError={() => {
        setOk(false);
        props.onStatus?.("failed");
      }}
    >
      {/* Webcam framing: eye level, chest-up. */}
      <Canvas dpr={[1, 1.5]} frameloop={visible ? "always" : "never"} onCreated={({ gl }) => { gl.toneMappingExposure = 1.0; }} camera={{ fov: props.compact ? 17 : 15, position: [0, -0.07, 1.85], near: 0.05, far: 20 }} gl={{ antialias: true, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping }} shadows={false} aria-label="Virtual interviewer" style={{ background: "#8d806f" }}>
        <Suspense fallback={null}>
          <Scene key={modelFor(props.persona)} {...props} />
        </Suspense>
      </Canvas>
    </Boundary>
  );
}

/* ------------------------------------------------------------------ rig */

/** Bone names differ between exporters ("Spine_02", "mixamorig:Spine", "Armature_Spine"): reduce them to the canonical rig name. */
const canon = (n: string) => n.replace(/^.*?mixamorig:?/i, "").replace(/^Armature_?/i, "").replace(/_\d+$/, "");

type Euler3 = [number, number, number];

/**
 * Seated interview pose, as rotations added to each bone's rest (T-pose) rotation, in radians.
 * Upper arms come down about 70 degrees, forearms bend forward as if resting on the armrests, thighs go forward 90
 * degrees and knees bend back 90 degrees. Values are tuned by eye against the model's bone axes.
 */
const SEATED: Record<string, Euler3> = {
  LeftShoulder: [0, 0, 0.08],
  RightShoulder: [0, 0, -0.08],
  LeftArm: [0.1, 0.05, 1.2],
  RightArm: [0.1, -0.05, -1.2],
  LeftForeArm: [0.0, 0.0, 0.35],
  RightForeArm: [0.0, 0.0, -0.35],
  Spine: [0.03, 0, 0],
  Spine1: [0.02, 0, 0],
  LeftUpLeg: [-1.55, 0, 0],
  RightUpLeg: [-1.55, 0, 0],
  LeftLeg: [1.55, 0, 0],
  RightLeg: [1.55, 0, 0],
};

interface Rig {
  root: THREE.Object3D;
  bones: Record<string, THREE.Bone>;
  base: Record<string, THREE.Quaternion>;
  morphMeshes: Array<THREE.Mesh & { morphTargetDictionary: Record<string, number>; morphTargetInfluences: number[] }>;
  hasJawMorph: boolean;
  hasBlinkMorph: boolean;
  mouth: THREE.Mesh | null;
  lids: THREE.Mesh[];
  offset: THREE.Vector3;
  dispose: () => void;
}

function softDisc(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const rg = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  rg.addColorStop(0, inner);
  rg.addColorStop(0.7, inner);
  rg.addColorStop(1, outer);
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An open mouth seen from the front: dark interior, upper teeth, tongue, a soft lip-coloured rim. */
function mouthTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 64;
  const g = c.getContext("2d")!;
  const clip = () => {
    g.beginPath();
    g.ellipse(64, 32, 56, 26, 0, 0, Math.PI * 2);
  };
  clip();
  g.fillStyle = "#3a1015";
  g.fill();
  g.save();
  clip();
  g.clip();
  g.fillStyle = "#f1ece6"; // upper teeth
  g.fillRect(0, 0, 128, 17);
  g.fillStyle = "#b5535c"; // tongue
  g.beginPath();
  g.ellipse(64, 62, 34, 15, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  clip();
  g.lineWidth = 5;
  g.strokeStyle = "rgba(150,52,60,0.9)"; // lip edge
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildRig(source: THREE.Object3D): Rig {
  const root = cloneSkinned(source);
  const bones: Record<string, THREE.Bone> = {};
  const morphMeshes: Rig["morphMeshes"] = [];
  root.traverse((o) => {
    const b = o as THREE.Bone;
    if (b.isBone) bones[canon(b.name)] = b;
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      m.frustumCulled = false; // posed bones move the mesh well outside its rest bounding box
      if (m.morphTargetDictionary && m.morphTargetInfluences?.length) morphMeshes.push(m as Rig["morphMeshes"][number]);
    }
  });

  // The model is authored in centimetres (its armature is scaled 100x): measure head-to-foot in the T-pose and scale to a 1.62 m seated-eye-height person.
  root.updateMatrixWorld(true);
  const hp = bones.Head?.getWorldPosition(new THREE.Vector3());
  const fp = bones.LeftFoot?.getWorldPosition(new THREE.Vector3());
  if (hp && fp && hp.y - fp.y > 0) root.scale.setScalar(1.55 / (hp.y - fp.y));
  root.updateMatrixWorld(true);

  // Mouth anchor. The bones' own axes differ from the mesh's, so directions come from the skeleton itself: "up" runs
  // from the head bone to the top of the head, "forward" points from the head bone to the eyes. Distances are in units of
  // the eye spacing (measured on both models: about 1.05 below the eye line and 0.5 in front of it).
  let mouthLocal: THREE.Vector3 | null = null;
  const topBone = bones.HeadTop_End;
  if (bones.Head && bones.LeftEye && bones.RightEye && topBone) {
    const wp = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
    const l = wp(bones.LeftEye);
    const r = wp(bones.RightEye);
    const eyeMid = l.clone().add(r).multiplyScalar(0.5);
    const ipd = l.distanceTo(r);
    const up = wp(topBone).sub(wp(bones.Head)).normalize();
    const fwd = eyeMid.clone().sub(wp(bones.Head));
    fwd.sub(up.clone().multiplyScalar(fwd.dot(up))).normalize();
    mouthLocal = bones.Head.worldToLocal(eyeMid.addScaledVector(up, -1.05 * ipd).addScaledVector(fwd, 0.5 * ipd));
  }

  // Pose out of the T-pose, remembering the posed rotation as the base for all animation.
  const base: Record<string, THREE.Quaternion> = {};
  const e = new THREE.Euler();
  for (const [name, b] of Object.entries(bones)) {
    const q = b.quaternion.clone();
    const add = SEATED[name];
    if (add) q.multiply(new THREE.Quaternion().setFromEuler(e.set(add[0], add[1], add[2])));
    b.quaternion.copy(q);
    base[name] = q;
  }

  const has = (names: string[]) => morphMeshes.some((m) => names.some((n) => n in m.morphTargetDictionary));
  const hasJawMorph = has(["jawOpen", "mouthOpen", "viseme_aa"]);
  const hasBlinkMorph = has(["eyeBlinkLeft", "eyeBlink_L"]);

  // No morph targets on this model: a soft dark mouth shape and eyelid patches stand in for them.
  const disposables: Array<{ dispose: () => void }> = [];
  let mouth: THREE.Mesh | null = null;
  const lids: THREE.Mesh[] = [];
  if (!hasJawMorph && bones.Head) {
    const tex = mouthTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
    const geo = new THREE.PlaneGeometry(0.05, 0.03);
    mouth = new THREE.Mesh(geo, mat);
    mouth.name = "mouthOverlay";
    mouth.renderOrder = 5;
    if (mouthLocal) mouth.position.copy(mouthLocal);
    else mouth.position.set(0, 0.04, 0.097);
    bones.Head.add(mouth);
    disposables.push(tex, mat, geo);
  }
  if (!hasBlinkMorph) {
    const tex = softDisc("rgba(226,178,152,1)", "rgba(226,178,152,0)");
    const geo = new THREE.PlaneGeometry(0.03, 0.017);
    disposables.push(tex, geo);
    for (const key of ["LeftEye", "RightEye"]) {
      const eye = bones[key];
      if (!eye) continue;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false });
      const lid = new THREE.Mesh(geo, mat);
      lid.name = "lid";
      lid.position.set(0, 0, 0.013);
      eye.add(lid);
      lids.push(lid);
      disposables.push(mat);
    }
  }

  return {
    root,
    bones,
    base,
    morphMeshes,
    hasJawMorph,
    hasBlinkMorph,
    mouth,
    lids,
    offset: new THREE.Vector3(),
    dispose: () => {
      disposables.forEach((d) => d.dispose());
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry?.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
          for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
          mat.dispose();
        }
      });
    },
  };
}

const MORPHS = {
  jaw: ["jawOpen", "mouthOpen", "viseme_aa"],
  funnel: ["mouthFunnel", "viseme_O"],
  pucker: ["mouthPucker", "viseme_U"],
  stretch: ["mouthStretch_L", "mouthStretch_R", "viseme_E"],
  smile: ["mouthSmile_L", "mouthSmile_R", "mouthSmileLeft", "mouthSmileRight"],
  press: ["mouthPress_L", "mouthPress_R", "mouthPressLeft", "mouthPressRight"],
  close: ["mouthClose"],
  browInner: ["browInnerUp"],
  browOuter: ["browOuterUp_L", "browOuterUp_R", "browOuterUpLeft", "browOuterUpRight"],
  blink: ["eyeBlink_L", "eyeBlink_R", "eyeBlinkLeft", "eyeBlinkRight"],
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function Scene({ persona, agent, analyser, fallbackEnergy, onStatus }: AvatarProps) {
  const MODEL = modelFor(persona);
  const gltf = useGLTF(MODEL, false);
  const rig = useMemo(() => buildRig(gltf.scene), [gltf.scene]);
  const anchor = useRef<THREE.Group>(null);
  const cur = useRef<Record<string, number>>({});
  const st = useRef({ nextBlink: 1.4, blinkT: -1, doubleBlink: false, nextSaccade: 0.5, gaze: new THREE.Vector2(), gazeTarget: new THREE.Vector2(), nodT: -1, nextNod: 3, energy: 0, jaw: 0, funnel: 0, wide: 0, fric: 0, placed: false });
  const freq = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const time = useRef<Float32Array<ArrayBuffer> | null>(null);
  const tmp = useMemo(() => ({ q: new THREE.Quaternion(), e: new THREE.Euler() }), []);

  // Centre the head on the origin so the camera framing is independent of the model's size and origin.
  useEffect(() => {
    const head = rig.bones.Head;
    if (!head || !anchor.current) return;
    anchor.current.position.set(0, 0, 0);
    anchor.current.updateMatrixWorld(true);
    const p = head.getWorldPosition(new THREE.Vector3());
    anchor.current.position.set(-p.x, -p.y - 0.09, -p.z);
    onStatus?.("ready");
  }, [rig, onStatus]);
  // Free GPU memory when the room closes, and drop the shared cache so a re-entry loads cleanly.
  useEffect(
    () => () => {
      rig.dispose();
      useGLTF.clear(MODEL);
    },
    [rig, MODEL],
  );

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const s = st.current;
    const targets: Record<string, number> = {};
    const set = (names: string[], v: number) => {
      for (const n of names) targets[n] = Math.max(targets[n] ?? 0, clamp01(v));
    };
    const speaking = agent === "speaking";
    const thinking = agent === "thinking";
    const listening = agent === "listening";

    // ---- audio analysis (what the student is actually hearing)
    let energy = 0;
    let f1 = 0;
    let f2 = 0;
    let fr = 0;
    if (speaking && analyser) {
      freq.current ??= new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      time.current ??= new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      analyser.getByteFrequencyData(freq.current);
      analyser.getFloatTimeDomainData(time.current);
      let sum = 0;
      for (let i = 0; i < time.current.length; i++) sum += time.current[i] * time.current[i];
      energy = Math.sqrt(sum / time.current.length);
      const hz = analyser.context.sampleRate / analyser.fftSize;
      const band = (lo: number, hi: number) => {
        let a = 0;
        let n = 0;
        for (let i = Math.floor(lo / hz); i <= Math.min(freq.current!.length - 1, Math.ceil(hi / hz)); i++) {
          a += freq.current![i];
          n++;
        }
        return n ? a / n / 255 : 0;
      };
      f1 = band(250, 900);
      f2 = band(1000, 2800);
      fr = band(3500, 8000);
    }
    // Real audio is only trusted when it is actually audible. The browser's own voice (speechSynthesis) gives no stream to
    // analyse, and a connected analyser can still read silence, so in both cases a syllable-rate wave drives the mouth.
    const audible = speaking && energy > 0.01;
    s.energy = lerp(s.energy, audible ? energy : 0, audible ? (energy > s.energy ? 0.6 : 0.28) : 0.2);
    let open = clamp01((s.energy - 0.008) * 11);
    const total = f1 + f2 + fr + 1e-4;
    let rounded = clamp01((f1 / total - 0.45) * 3.2) * open;
    let spread = clamp01((f2 / total - 0.36) * 3.6) * open;
    let fric = clamp01((fr / total - 0.2) * 4.5) * open;
    if (speaking && !audible) {
      // word-level pauses (slow) x syllables (about 4 to 6 per second) x vowel shape (aa -> O -> E)
      const gate = clamp01(0.62 + 0.55 * Math.sin(t * 1.7) + 0.25 * Math.sin(t * 0.63 + 1.3) + fallbackEnergy.current * 0.3);
      const syl = clamp01(0.5 + 0.34 * Math.sin(t * 29) + 0.2 * Math.sin(t * 17.3 + 0.8) + 0.12 * Math.sin(t * 7.1));
      open = clamp01(syl * gate * 0.95);
      rounded = clamp01(Math.sin(t * 5.3) * 0.9) * open;
      spread = clamp01(Math.sin(t * 3.7 + 2) * 0.9) * open;
      fric = 0;
      s.energy = lerp(s.energy, open * 0.05, 0.3); // drives the head and brow motion below
    }
    fallbackEnergy.current *= Math.exp(-dt * 3); // word-boundary pulse from the browser voice decays here
    s.jaw = lerp(s.jaw, open * (1 - 0.35 * spread - 0.25 * fric) * 0.62, 0.5);
    s.funnel = lerp(s.funnel, rounded * 0.75, 0.45);
    s.wide = lerp(s.wide, spread * 0.6, 0.45);
    s.fric = lerp(s.fric, fric, 0.45);
    set(MORPHS.jaw, s.jaw);
    set(MORPHS.funnel, s.funnel);
    set(MORPHS.pucker, s.funnel * 0.35);
    set(MORPHS.stretch, s.wide * 0.55);
    set(MORPHS.press, s.fric * 0.4);
    set(MORPHS.close, speaking && open < 0.06 ? 0.3 : 0);

    // ---- expression
    const smileBase = speaking ? 0.12 : listening ? 0.22 : thinking ? 0.0 : 0.1;
    set(MORPHS.smile, smileBase + s.wide * 0.25);
    set(MORPHS.browInner, thinking ? 0.3 : listening ? 0.14 : speaking ? 0.08 + s.energy * 1.2 : 0.05);
    set(MORPHS.browOuter, thinking ? 0 : listening ? 0.1 : speaking ? s.energy * 0.9 : 0);

    // ---- blinking every 3 to 5 seconds, sometimes twice
    if (t > s.nextBlink && s.blinkT < 0) {
      s.blinkT = 0;
      s.doubleBlink = Math.random() < 0.18;
    }
    let blink = 0;
    if (s.blinkT >= 0) {
      s.blinkT += dt;
      blink = s.blinkT < 0.075 ? s.blinkT / 0.075 : Math.max(0, 1 - (s.blinkT - 0.075) / 0.11);
      if (s.blinkT > 0.185) {
        s.blinkT = -1;
        s.nextBlink = t + (s.doubleBlink ? 0.18 : 3 + Math.random() * 2);
        s.doubleBlink = false;
      }
    }
    set(MORPHS.blink, blink);
    for (const lid of rig.lids) (lid.material as THREE.MeshBasicMaterial).opacity = blink;

    // ---- morph targets, smoothed (only meshes that have them)
    if (rig.morphMeshes.length) {
      const all = new Set([...Object.keys(cur.current), ...Object.keys(targets)]);
      for (const name of all) {
        const target = targets[name] ?? 0;
        const k = name.startsWith("eyeBlink") ? 1 - Math.exp(-dt * 40) : name.startsWith("mouth") || name === "jawOpen" || name.startsWith("viseme") ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 9);
        cur.current[name] = lerp(cur.current[name] ?? 0, target, k);
        for (const m of rig.morphMeshes) {
          const idx = m.morphTargetDictionary[name];
          if (idx !== undefined) m.morphTargetInfluences[idx] = cur.current[name];
        }
      }
    }
    // ---- no mouth morphs: the soft mouth shape opens with the audio, and the jaw bone drops if the rig has one
    if (rig.mouth) {
      const mat = rig.mouth.material as THREE.MeshBasicMaterial;
      mat.opacity = lerp(mat.opacity, clamp01(s.jaw * 4 - 0.05), 0.6);
      rig.mouth.scale.set(0.8 + s.funnel * -0.3 + s.wide * 0.45, 0.12 + s.jaw * 2.4, 1);
    }

    // ---- eye gaze: small saccades around the camera, up and to the side while thinking
    if (t > s.nextSaccade) {
      s.nextSaccade = t + 0.7 + Math.random() * 2.2;
      if (thinking) s.gazeTarget.set(-0.16 + Math.random() * 0.06, -0.12 + Math.random() * 0.06);
      else if (speaking && Math.random() < 0.25) s.gazeTarget.set((Math.random() - 0.5) * 0.28, (Math.random() - 0.5) * 0.14);
      else s.gazeTarget.set((Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.06);
    }
    s.gaze.lerp(s.gazeTarget, 1 - Math.exp(-dt * 14));

    // ---- bones: breathing, sway, nods, gestures (always relative to the seated base pose)
    const rot = (name: string, x: number, y: number, z: number) => {
      const b = rig.bones[name];
      const base = rig.base[name];
      if (!b || !base) return;
      b.quaternion.copy(base).multiply(tmp.q.setFromEuler(tmp.e.set(x, y, z)));
    };
    if (listening && t > s.nextNod && s.nodT < 0) s.nodT = 0;
    let nod = 0;
    if (s.nodT >= 0) {
      s.nodT += dt;
      nod = Math.sin((s.nodT / 0.7) * Math.PI) * 0.07;
      if (s.nodT > 0.7) {
        s.nodT = -1;
        s.nextNod = t + 3.5 + Math.random() * 4;
      }
    }
    const br = Math.sin(t * 1.35);
    rot("Spine", 0.03 + br * 0.008, 0, 0);
    rot("Spine1", 0.02 + br * 0.01, Math.sin(t * 0.3) * 0.01, 0);
    rot("Spine2", br * 0.008, 0, 0);
    const talk = s.energy * 0.35;
    const headX = (thinking ? -0.07 : listening ? 0.015 : 0) + Math.sin(t * 0.55) * 0.012 + nod + talk * (rig.hasJawMorph ? 0.5 : 1.4);
    const headY = Math.sin(t * 0.33) * 0.045 + Math.sin(t * 0.91) * 0.012 + (thinking ? 0.06 : 0) + (speaking ? Math.sin(t * 1.7) * s.energy * 0.5 : 0);
    const headZ = (thinking ? 0.035 : 0) + Math.sin(t * 0.41) * 0.01;
    rot("Neck", headX * 0.4, headY * 0.4, headZ * 0.4);
    rot("Head", headX * 0.6, headY * 0.6, headZ * 0.6);
    // forearms rest on the armrests and lift a little while speaking
    const lift = speaking ? s.energy * 0.6 + Math.sin(t * 2.2) * 0.02 : 0;
    const sp = SEATED.LeftForeArm;
    rot("LeftForeArm", sp[0] - lift, sp[1], sp[2]);
    const sr = SEATED.RightForeArm;
    rot("RightForeArm", sr[0] - lift * 0.8, sr[1], sr[2]);
    for (const [key, side] of [["LeftEye", 1], ["RightEye", 1]] as const) rot(key, -s.gaze.y * side, s.gaze.x * side, 0);
  });

  return (
    <>
      <color attach="background" args={["#8d806f"]} />
      <OfficeBackdrop kind="office" />
      <StudioLights />
      <group ref={anchor}>
        <primitive object={rig.root} />
      </group>
      <OfficeChair position={[0, -0.18, -0.2]} />
    </>
  );
}
