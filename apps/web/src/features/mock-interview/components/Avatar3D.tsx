"use client";
import { Component, Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Persona } from "@/features/mock-interview/schemas/types";
import type { Agent } from "@/features/mock-interview/hooks/useInterview";

/**
 * The interviewer: a rigged 3D head with the 52 ARKit blendshapes (facecap.glb from the three.js examples, MIT),
 * dressed and placed in a procedural room per persona. Everything that moves is driven by state:
 *  - lip-sync: real-time analysis of the audio that is actually playing (loudness + formant bands -> visemes)
 *  - blinking, breathing, head and eye movement: procedural
 *  - listening / thinking / speaking: different posture, gaze and brow behaviour
 * It is a synthetic character, not a real person. The same head is used for every persona; they differ in attire,
 * room, name and voice.
 */

export interface AvatarProps {
  persona: Pick<Persona, "attire" | "room">;
  agent: Agent;
  analyser: AnalyserNode | null;
  fallbackEnergy: MutableRefObject<number>;
  onStatus?: (s: "loading" | "ready" | "failed") => void;
  compact?: boolean;
}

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
    }
  }, []);
  if (!ok) return null;
  return (
    <Boundary onError={() => { setOk(false); props.onStatus?.("failed"); }}>
      <Canvas dpr={[1, 1.5]} frameloop={visible ? "always" : "never"} onCreated={({ gl }) => { gl.toneMappingExposure = 1.05; }} camera={{ fov: props.compact ? 17 : 15, position: [0, -0.045, 1.5], near: 0.05, far: 20 }} gl={{ antialias: true, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping }} shadows={false} aria-label="Virtual interviewer" style={{ background: "#0d1220" }}>
        <Suspense fallback={null}>
          <Scene {...props} />
        </Suspense>
      </Canvas>
    </Boundary>
  );
}

const ARKIT = {
  blink: ["eyeBlink_L", "eyeBlink_R"],
  smile: ["mouthSmile_L", "mouthSmile_R"],
  stretch: ["mouthStretch_L", "mouthStretch_R"],
  press: ["mouthPress_L", "mouthPress_R"],
  lowerDown: ["mouthLowerDown_L", "mouthLowerDown_R"],
  upperUp: ["mouthUpperUp_L", "mouthUpperUp_R"],
  cheek: ["cheekSquint_L", "cheekSquint_R"],
  browDown: ["browDown_L", "browDown_R"],
  browOuter: ["browOuterUp_L", "browOuterUp_R"],
  squint: ["eyeSquint_L", "eyeSquint_R"],
};

interface Rig {
  root: THREE.Group;
  head: THREE.Mesh & { morphTargetDictionary: Record<string, number>; morphTargetInfluences: number[] };
  eyeL?: THREE.Object3D;
  eyeR?: THREE.Object3D;
  neckY: number;
  headTop: number;
}

function useRig(onStatus?: AvatarProps["onStatus"]): Rig | null {
  const gl = useThree((s) => s.gl);
  const [rig, setRig] = useState<Rig | null>(null);
  useEffect(() => {
    let dead = false;
    let loaded: THREE.Object3D | null = null;
    onStatus?.("loading");
    const ktx2 = new KTX2Loader().setTranscoderPath("/basis/").detectSupport(gl);
    const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
    loader.load(
      "/avatars/facecap.glb",
      (gltf) => {
        loaded = gltf.scene;
        if (dead) return;
        let head: Rig["head"] | null = null;
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).length > 40) head = m as Rig["head"];
        });
        if (!head) {
          onStatus?.("failed");
          return;
        }
        // The scanned texture is nearly grey; a warm multiply tint gives natural skin tone.
        const hm = (head as THREE.Mesh).material as THREE.MeshStandardMaterial;
        if (hm.color) hm.color.set('#f6cdb4');
        const root = new THREE.Group();
        root.add(gltf.scene);
        // Normalise: centre the model and scale it so the head is about 0.26 units tall.
        gltf.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        const scale = 0.27 / size.y;
        gltf.scene.scale.multiplyScalar(scale);
        gltf.scene.updateMatrixWorld(true);
        const b2 = new THREE.Box3().setFromObject(gltf.scene);
        const c = b2.getCenter(new THREE.Vector3());
        gltf.scene.position.sub(new THREE.Vector3(c.x, c.y, c.z));
        gltf.scene.updateMatrixWorld(true);
        const b3 = new THREE.Box3().setFromObject(gltf.scene);
        const find = (n: string) => gltf.scene.getObjectByName(n) ?? undefined;
        setRig({ root, head, eyeL: find("grp_eyeLeft") ?? find("eyeLeft"), eyeR: find("grp_eyeRight") ?? find("eyeRight"), neckY: b3.min.y, headTop: b3.max.y });
        onStatus?.("ready");
      },
      undefined,
      (e) => { console.error('[avatar] load failed', e); onStatus?.("failed"); },
    );
    return () => {
      dead = true;
      ktx2.dispose();
      // Free the GPU memory of the head when the room closes.
      loaded?.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
      });
    };
  }, [gl]);
  return rig;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function Scene({ persona, agent, analyser, fallbackEnergy, onStatus }: AvatarProps) {
  const rig = useRig(onStatus);
  const body = useRef<THREE.Group>(null);
  const headGroup = useRef<THREE.Group>(null);
  const cur = useRef<Record<string, number>>({});
  const st = useRef({ nextBlink: 1.2, blinkT: -1, doubleBlink: false, nextSaccade: 0.5, gaze: new THREE.Vector2(), gazeTarget: new THREE.Vector2(), nodT: -1, nextNod: 3, energy: 0, lastSpeakAt: 0, jaw: 0, funnel: 0, wide: 0, fric: 0 });
  const freq = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const time = useRef<Float32Array<ArrayBuffer> | null>(null);

  useFrame((state, dt) => {
    if (!rig) return;
    const t = state.clock.elapsedTime;
    const s = st.current;
    const targets: Record<string, number> = {};
    const set = (names: string | string[], v: number) => {
      for (const n of Array.isArray(names) ? names : [names]) targets[n] = Math.max(targets[n] ?? 0, clamp01(v));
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
    } else if (speaking) {
      energy = fallbackEnergy.current * (0.05 + 0.04 * Math.sin(t * 17)); // browser voice: no audio to analyse, mouth follows word timing only
      f1 = 0.4;
      f2 = 0.3 + 0.2 * Math.sin(t * 9);
    }
    s.energy = lerp(s.energy, energy, energy > s.energy ? 0.6 : 0.28);
    const open = clamp01((s.energy - 0.008) * 11);
    const total = f1 + f2 + fr + 1e-4;
    const rounded = clamp01((f1 / total - 0.45) * 3.2) * open; // strong low formant, weak upper: o / u
    const spread = clamp01((f2 / total - 0.36) * 3.6) * open; // strong upper formant: e / i
    const fric = clamp01((fr / total - 0.2) * 4.5) * open; // hiss: s / sh / f
    s.jaw = lerp(s.jaw, open * (1 - 0.35 * spread - 0.25 * fric) * 0.62, 0.5);
    s.funnel = lerp(s.funnel, rounded * 0.75, 0.45);
    s.wide = lerp(s.wide, spread * 0.6, 0.45);
    s.fric = lerp(s.fric, fric, 0.45);
    set("jawOpen", s.jaw);
    set(ARKIT.lowerDown, s.jaw * 0.7);
    set(ARKIT.upperUp, s.jaw * 0.25 + s.wide * 0.2);
    set("mouthFunnel", s.funnel);
    set("mouthPucker", s.funnel * 0.35);
    set(ARKIT.stretch, s.wide * 0.55);
    set(ARKIT.press, s.fric * 0.4);
    set("mouthClose", speaking && open < 0.06 ? 0.3 : 0);
    if (speaking) s.lastSpeakAt = t;

    // ---- expression
    const smileBase = speaking ? 0.12 : listening ? 0.22 : thinking ? 0.0 : 0.1;
    set(ARKIT.smile, smileBase + s.wide * 0.25);
    set(ARKIT.cheek, smileBase * 0.5);
    if (thinking) {
      set("browInnerUp", 0.3);
      set(ARKIT.browDown, 0.12);
      set(ARKIT.press, 0.12);
    } else if (listening) {
      set("browInnerUp", 0.14 + 0.05 * Math.sin(t * 0.8));
      set(ARKIT.browOuter, 0.1);
    } else if (speaking) {
      set("browInnerUp", 0.08 + s.energy * 1.2);
      set(ARKIT.browOuter, s.energy * 0.9);
    } else set("browInnerUp", 0.05);

    // ---- blinking
    if (t > s.nextBlink && s.blinkT < 0) {
      s.blinkT = 0;
      s.doubleBlink = Math.random() < 0.18;
    }
    let blink = 0;
    if (s.blinkT >= 0) {
      s.blinkT += dt;
      const d = 0.075 + 0.11;
      blink = s.blinkT < 0.075 ? s.blinkT / 0.075 : Math.max(0, 1 - (s.blinkT - 0.075) / 0.11);
      if (s.blinkT > d) {
        s.blinkT = -1;
        s.nextBlink = t + (s.doubleBlink ? 0.18 : 2.2 + Math.random() * 3.6);
        s.doubleBlink = false;
      }
    }
    set(ARKIT.blink, blink);
    set(ARKIT.squint, thinking ? 0.18 : 0);

    // ---- eye gaze: small saccades around the camera, up and to the side while thinking
    if (t > s.nextSaccade) {
      s.nextSaccade = t + 0.7 + Math.random() * 2.2;
      if (thinking) s.gazeTarget.set(-0.16 + Math.random() * 0.06, -0.12 + Math.random() * 0.06);
      else if (speaking && Math.random() < 0.25) s.gazeTarget.set((Math.random() - 0.5) * 0.28, (Math.random() - 0.5) * 0.14);
      else s.gazeTarget.set((Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.06);
    }
    s.gaze.lerp(s.gazeTarget, 1 - Math.exp(-dt * 14));
    if (rig.eyeL) rig.eyeL.rotation.set(-s.gaze.y, s.gaze.x, 0);
    if (rig.eyeR) rig.eyeR.rotation.set(-s.gaze.y, s.gaze.x, 0);

    // ---- morph targets, smoothed
    const dict = rig.head.morphTargetDictionary;
    const infl = rig.head.morphTargetInfluences;
    const all = new Set([...Object.keys(cur.current), ...Object.keys(targets)]);
    for (const name of all) {
      const idx = dict[name];
      if (idx === undefined) continue;
      const target = targets[name] ?? 0;
      const k = name.startsWith("eyeBlink") ? 1 - Math.exp(-dt * 40) : name === "jawOpen" || name.startsWith("mouth") ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 9);
      cur.current[name] = lerp(cur.current[name] ?? 0, target, k);
      infl[idx] = cur.current[name];
    }

    // ---- head and body: breathing, sway, nods
    const g = headGroup.current;
    if (g) {
      if (listening && t > s.nextNod && s.nodT < 0) s.nodT = 0;
      let nod = 0;
      if (s.nodT >= 0) {
        s.nodT += dt;
        nod = Math.sin((s.nodT / 0.7) * Math.PI) * 0.055;
        if (s.nodT > 0.7) {
          s.nodT = -1;
          s.nextNod = t + 3.5 + Math.random() * 4;
        }
      }
      const baseX = thinking ? -0.07 : listening ? 0.015 : 0;
      const baseZ = thinking ? 0.035 : 0;
      g.rotation.x = lerp(g.rotation.x, baseX + Math.sin(t * 0.55) * 0.012 + nod + s.energy * 0.35, 0.08);
      g.rotation.y = lerp(g.rotation.y, Math.sin(t * 0.33) * 0.045 + Math.sin(t * 0.91) * 0.012 + (thinking ? 0.06 : 0) + (speaking ? Math.sin(t * 1.7) * s.energy * 0.5 : 0), 0.06);
      g.rotation.z = lerp(g.rotation.z, baseZ + Math.sin(t * 0.41) * 0.01, 0.06);
      g.position.y = Math.sin(t * 1.35) * 0.0016;
    }
    if (body.current) {
      const br = Math.sin(t * 1.35);
      body.current.scale.set(1 + br * 0.006, 1 + br * 0.011, 1 + br * 0.006);
      body.current.position.y = rig.neckY + 0.035 + br * 0.0015;
    }
  });

  const a = persona.attire;
  return (
    <>
      <color attach="background" args={["#0d1220"]} />
      <fog attach="fog" args={["#0d1220", 2.2, 5]} />
      <Room kind={persona.room} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[0.9, 0.9, 1.4]} intensity={2.1} color="#ffe9d2" />
      <directionalLight position={[-1.2, 0.4, 0.2]} intensity={1.15} color="#8fb4ff" />
      <pointLight position={[0, 0.5, 0.9]} intensity={0.6} color="#fff3e6" />
      {/* a faint cool rim from behind lifts the head off the room and reads as a studio setup */}
      <directionalLight position={[0, 1.2, -1.2]} intensity={0.8} color="#b8c9ff" />
      {rig && (
        <group>
          <group ref={headGroup}>
            <primitive object={rig.root} />
            <Hair rig={rig} seed={persona.attire.jacket} />
          </group>
          <group ref={body} position={[0, rig.neckY + 0.035, -0.01]}>
            <Torso jacket={a.jacket} shirt={a.shirt} tie={a.tie} />
          </group>
        </group>
      )}
    </>
  );
}

function Torso({ jacket, shirt, tie }: { jacket: string; shirt: string; tie: string | null }) {
  const jm = useMemo(() => new THREE.MeshStandardMaterial({ color: jacket, roughness: 0.78, metalness: 0.03 }), [jacket]);
  const jm2 = useMemo(() => new THREE.MeshStandardMaterial({ color: new THREE.Color(jacket).multiplyScalar(1.25), roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide }), [jacket]);
  const sm = useMemo(() => new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.65, side: THREE.DoubleSide }), [shirt]);
  const tm = useMemo(() => new THREE.MeshStandardMaterial({ color: tie ?? shirt, roughness: 0.45, metalness: 0.1 }), [tie, shirt]);
  const neckMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a47b63', roughness: 0.8 }), []);
  const tri = (pts: Array<[number, number]>) => {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) sh.lineTo(x, y);
    sh.closePath();
    return new THREE.ShapeGeometry(sh);
  };
  const shirtV = useMemo(() => tri([[-0.034, 0.0], [0.034, 0.0], [0.0, -0.17]]), []);
  const lapelL = useMemo(() => tri([[-0.034, 0.002], [-0.1, -0.01], [-0.078, -0.07], [-0.09, -0.095], [-0.004, -0.185]]), []);
  const lapelR = useMemo(() => tri([[0.034, 0.002], [0.1, -0.01], [0.078, -0.07], [0.09, -0.095], [0.004, -0.185]]), []);
  const front = 0.092; // chest surface in front of the neck, tuned by eye
  return (
    <group position={[0, -0.02, 0]}>
      {/* neck, in the face's skin tone, running from under the jaw into the collar */}
      <mesh position={[0, 0.05, -0.002]} material={neckMat}><cylinderGeometry args={[0.037, 0.044, 0.13, 28]} /></mesh>
      {/* shoulders (sloped) and torso */}
      <mesh position={[0, -0.105, -0.02]} scale={[1.55, 0.52, 0.6]} material={jm}><sphereGeometry args={[0.2, 48, 28]} /></mesh>
      <mesh position={[0, -0.33, -0.03]} scale={[1.5, 1, 0.6]} material={jm}><cylinderGeometry args={[0.2, 0.21, 0.42, 40]} /></mesh>
      {/* shirt under the jacket opening, with a collar that stands around the neck */}
      <mesh geometry={shirtV} position={[0, 0.0, front - 0.004]} rotation={[-0.32, 0, 0]} material={sm} />
      <mesh position={[-0.026, 0.012, 0.04]} rotation={[0.2, 0.6, 0.25]} material={sm}><boxGeometry args={[0.032, 0.014, 0.006]} /></mesh>
      <mesh position={[0.026, 0.012, 0.04]} rotation={[0.2, -0.6, -0.25]} material={sm}><boxGeometry args={[0.032, 0.014, 0.006]} /></mesh>
      {tie && (
        <>
          <mesh position={[0, -0.012, front + 0.008]} rotation={[-0.32, 0, 0]} material={tm}><boxGeometry args={[0.022, 0.02, 0.012]} /></mesh>
          <mesh position={[0, -0.09, front + 0.012]} rotation={[-0.32, 0, 0]} material={tm}><boxGeometry args={[0.026, 0.14, 0.006]} /></mesh>
        </>
      )}
      {/* lapels */}
      <mesh geometry={lapelL} position={[0, 0.0, front + 0.002]} rotation={[-0.32, 0, 0]} material={jm2} />
      <mesh geometry={lapelR} position={[0, 0.0, front + 0.002]} rotation={[-0.32, 0, 0]} material={jm2} />
    </group>
  );
}

/** A simple, calm room behind the interviewer. Different per persona, always out of focus and dark enough not to distract. */
function Room({ kind }: { kind: "office" | "library" | "studio" }) {
  const wall = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(128, 120, 10, 128, 128, 200);
    const [inner, outer] = kind === "office" ? ["#2c3a56", "#0f1626"] : kind === "library" ? ["#3a2f2a", "#14100e"] : ["#2b2f4a", "#10121f"];
    grad.addColorStop(0, inner);
    grad.addColorStop(1, outer);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [kind]);
  const books = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ x: -1.15 + i * 0.09, h: 0.12 + ((i * 37) % 7) * 0.012, c: ["#3a2222", "#223540", "#3a3422", "#223d2e", "#2e2240", "#40372c"][i % 6] })), []);
  return (
    <group position={[0, 0, -1.3]}>
      <mesh><planeGeometry args={[6, 4]} /><meshBasicMaterial map={wall} /></mesh>
      {kind === "office" && (
        <group position={[0.75, 0.15, 0.02]}>
          <mesh><planeGeometry args={[0.8, 0.9]} /><meshBasicMaterial color="#8fb7e8" transparent opacity={0.28} /></mesh>
          <mesh position={[0, 0, 0.005]}><planeGeometry args={[0.02, 0.9]} /><meshBasicMaterial color="#0b1020" /></mesh>
          <mesh position={[0, 0, 0.005]}><planeGeometry args={[0.8, 0.02]} /><meshBasicMaterial color="#0b1020" /></mesh>
        </group>
      )}
      {(kind === "library" || kind === "office") && (
        <group position={[kind === "library" ? 0 : -0.55, kind === "library" ? -0.1 : -0.3, 0.03]}>
          {[0.3, 0, -0.3].map((y) => (
            <group key={y} position={[kind === "library" ? 0 : 0.1, y, 0]}>
              <mesh position={[0, -0.075, 0]}><boxGeometry args={[kind === "library" ? 2.5 : 1.0, 0.012, 0.1]} /><meshBasicMaterial color="#1a1512" /></mesh>
              {books.slice(0, kind === "library" ? 26 : 10).map((b, i) => (
                <mesh key={i} position={[kind === "library" ? b.x : -0.4 + i * 0.09, b.h / 2 - 0.07, 0.02]}><boxGeometry args={[0.065, b.h, 0.07]} /><meshBasicMaterial color={b.c} /></mesh>
              ))}
            </group>
          ))}
        </group>
      )}
      {kind === "studio" && (
        <>
          <mesh position={[-0.9, 0.1, 0.03]}><planeGeometry args={[0.02, 1.4]} /><meshBasicMaterial color="#6ea8ff" /></mesh>
          <mesh position={[0.9, 0.1, 0.03]}><planeGeometry args={[0.02, 1.4]} /><meshBasicMaterial color="#c58bff" /></mesh>
        </>
      )}
    </group>
  );
}

const HAIR_COLOURS = ["#1b1411", "#2a1d16", "#3a281c", "#15110f", "#4a3626"];

/** Procedural hair and eyebrows. The scanned head is bald, so a real-looking interviewer needs both. */
function Hair({ rig, seed }: { rig: Rig; seed: string }) {
  const colour = useMemo(() => HAIR_COLOURS[[...seed].reduce((n, c) => n + c.charCodeAt(0), 0) % HAIR_COLOURS.length], [seed]);
  const mat = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#808080";
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const v = 90 + Math.random() * 120;
      g.strokeStyle = `rgb(${v},${v},${v})`;
      g.lineWidth = 0.6 + Math.random() * 1.1;
      const x = Math.random() * 256;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + (Math.random() - 0.5) * 14, 256);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55, metalness: 0.1, bumpMap: tex, bumpScale: 1.6, map: tex });
  }, [colour]);
  const brow = useMemo(() => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.8 }), [colour]);
  const eye = useMemo(() => {
    const l = new THREE.Vector3();
    const r = new THREE.Vector3();
    rig.eyeL?.getWorldPosition(l);
    rig.eyeR?.getWorldPosition(r);
    rig.root.worldToLocal(l);
    rig.root.worldToLocal(r);
    return { l, r };
  }, [rig]);
  const crown = eye.l.y + 0.098;
  return (
    <group>
      {/* skull cap: sits just outside the scalp, open at the front so the forehead stays visible */}
      <mesh material={mat} position={[0, crown - 0.082, -0.03]} scale={[0.082, 0.082, 0.094]}>
        <sphereGeometry args={[1, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
      </mesh>
      {/* fringe: a short swept band along the hairline */}
      <mesh material={mat} position={[0.004, crown - 0.026, 0.036]} rotation={[0.5, 0, -0.08]} scale={[0.06, 0.01, 0.03]}>
        <sphereGeometry args={[1, 32, 16]} />
      </mesh>
      {/* eyebrows */}
      {[eye.l, eye.r].map((e, i) => (
        <mesh key={i} material={brow} position={[e.x, e.y + 0.02, e.z + 0.022]} rotation={[-0.12, 0, (i === 0 ? -1 : 1) * 0.1]} scale={[0.026, 0.0038, 0.006]}>
          <sphereGeometry args={[1, 16, 12]} />
        </mesh>
      ))}
    </group>
  );
}
