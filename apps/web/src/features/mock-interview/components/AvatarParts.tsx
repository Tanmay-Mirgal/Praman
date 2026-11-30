"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { Environment, Lightformer } from "@react-three/drei";

/**
 * Everything around the scanned face: studio lighting, a softly blurred office behind it, a tailored suit and hair.
 * All of it is procedural (canvas textures, lathe and bevelled extrusions) so no extra downloads are needed and every
 * texture and geometry is disposed when the room closes.
 */

/* ------------------------------------------------------------------ helpers */

function useDisposable<T extends { dispose: () => void }>(factory: () => T, deps: unknown[]): T {
  const v = useMemo(factory, deps);
  useEffect(() => () => v.dispose(), [v]);
  return v;
}

/** A fine diagonal twill, used as a bump map so cloth reads as woven instead of flat plastic. */
function twillTexture(repeat: number, strength = 0.5) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 128, 128);
  for (let i = -128; i < 256; i += 3) {
    g.strokeStyle = `rgba(255,255,255,${0.18 * strength})`;
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.stroke();
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(0,0,0,${0.03 * strength})`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}


/* ------------------------------------------------------------------ lighting */

/** Three-point video-call lighting plus a small procedural reflection map so eyes and skin pick up soft window and softbox highlights. */
export function StudioLights() {
  return (
    <>
      <hemisphereLight args={["#fff4e6", "#6d6358", 0.55]} />
      {/* key: warm, front and to the right of the camera */}
      <directionalLight position={[0.9, 0.7, 1.5]} intensity={1.9} color="#ffe3c6" />
      {/* fill: cool daylight from the window side */}
      <directionalLight position={[-1.3, 0.35, 0.7]} intensity={0.85} color="#bcd3ff" />
      {/* rim: lifts hair and shoulders off the room */}
      <directionalLight position={[0.2, 1.1, -1.1]} intensity={0.95} color="#ffe9cf" />
      {/* a soft point near the lens gives the corneas their catchlight */}
      <pointLight position={[0.18, 0.12, 0.9]} intensity={0.35} color="#fff7ee" distance={3} />
      <Environment resolution={64} frames={1} environmentIntensity={0.55}>
        <color attach="background" args={["#2a2622"]} />
        <Lightformer form="rect" intensity={3.2} color="#ffe6cc" position={[1.4, 1, 2]} scale={[1.6, 1.1, 1]} />
        <Lightformer form="rect" intensity={2.1} color="#cfe0ff" position={[-2.2, 0.6, 0.6]} rotation-y={Math.PI / 2} scale={[1.8, 1.4, 1]} />
        <Lightformer form="rect" intensity={1.2} color="#ffffff" position={[0, 2.4, 0.4]} rotation-x={Math.PI / 2} scale={[2.4, 2.4, 1]} />
      </Environment>
    </>
  );
}

/* ------------------------------------------------------------------ office backdrop */

type Room = "office" | "library" | "studio";

/** A painted, out-of-focus corporate office: warm wall, a bright window, soft bokeh, a plant and a desk lamp. Gradients only, so it is genuinely soft on every browser. */
function paintOffice(kind: Room) {
  const W = 1280;
  const H = 800;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const warm = kind === "library" ? ["#5a4636", "#2b211a"] : kind === "studio" ? ["#2c3042", "#14161f"] : ["#cfc3b3", "#8d806f"];
  const wall = g.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, warm[0]);
  wall.addColorStop(1, warm[1]);
  g.fillStyle = wall;
  g.fillRect(0, 0, W, H);

  const glow = (x: number, y: number, r: number, color: string, a: number) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, color.replace("A", String(a)));
    rg.addColorStop(1, color.replace("A", "0"));
    g.fillStyle = rg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };

  if (kind === "office") {
    // glass wall with a sunlit window on the cool side
    const win = g.createLinearGradient(W * 0.66, 0, W, 0);
    win.addColorStop(0, "rgba(214,232,255,0.55)");
    win.addColorStop(1, "rgba(255,244,226,0.9)");
    g.fillStyle = win;
    g.fillRect(W * 0.7, H * 0.06, W * 0.3, H * 0.72);
    g.fillStyle = "rgba(60,56,52,0.35)";
    g.fillRect(W * 0.835, H * 0.06, 6, H * 0.72);
    g.fillRect(W * 0.7, H * 0.4, W * 0.3, 6);
    glow(W * 0.85, H * 0.3, 360, "rgba(255,246,228,A)", 0.55);
    // conference-room glass partition on the far left
    g.fillStyle = "rgba(190,206,222,0.22)";
    g.fillRect(0, H * 0.1, W * 0.22, H * 0.6);
    g.fillStyle = "rgba(70,66,62,0.3)";
    g.fillRect(W * 0.11, H * 0.1, 5, H * 0.6);
    // out-of-focus ceiling lights and office bokeh
    for (let i = 0; i < 16; i++) {
      const x = 80 + i * 76 + ((i * 53) % 40);
      const y = 70 + ((i * 97) % 90);
      glow(x, y, 46 + (i % 3) * 14, "rgba(255,244,222,A)", 0.5);
    }
    // plant (soft leaf blobs) bottom left
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI;
      glow(150 + Math.cos(a) * 90 + (i % 3) * 14, H * 0.66 - Math.sin(a) * 120 + (i % 4) * 10, 58, "rgba(66,98,62,A)", 0.55);
    }
    g.fillStyle = "rgba(60,44,34,0.6)";
    g.fillRect(110, H * 0.72, 80, 70);
    // desk with a warm lamp in the distance
    const desk = g.createLinearGradient(0, H * 0.78, 0, H);
    desk.addColorStop(0, "rgba(96,70,52,0.85)");
    desk.addColorStop(1, "rgba(52,38,30,0.95)");
    g.fillStyle = desk;
    g.fillRect(0, H * 0.8, W, H * 0.2);
    glow(W * 0.58, H * 0.74, 150, "rgba(255,196,120,A)", 0.7);
    glow(W * 0.58, H * 0.74, 40, "rgba(255,226,170,A)", 0.95);
  } else if (kind === "library") {
    for (let i = 0; i < 30; i++) glow(60 + i * 42, 160 + ((i * 71) % 420), 44, ["rgba(120,70,50,A)", "rgba(70,90,110,A)", "rgba(120,100,60,A)"][i % 3], 0.5);
    glow(W * 0.5, H * 0.2, 300, "rgba(255,214,160,A)", 0.45);
  } else {
    glow(W * 0.2, H * 0.5, 260, "rgba(110,168,255,A)", 0.6);
    glow(W * 0.8, H * 0.5, 260, "rgba(197,139,255,A)", 0.55);
  }
  // soft vignette so the edge of the frame falls away like a lens
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(20,16,12,0.45)");
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

export function OfficeBackdrop({ kind }: { kind: Room }) {
  const tex = useDisposable(() => paintOffice(kind), [kind]);
  return (
    <mesh position={[0, 0.02, -1.3]}>
      <planeGeometry args={[1.38, 0.86]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ office chair */

/** Rounded slab with a soft bevel, used for the backrest, headrest and side bolsters. */
function roundedSlab(w: number, h: number, d: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: d * 0.45, bevelSize: d * 0.45, bevelSegments: 4, curveSegments: 10 });
}

/** A high-back ergonomic office chair seen over the interviewer's shoulders: charcoal woven fabric, rounded backrest and a separate headrest. */
export function OfficeChair({ position = [0, 0, 0] as [number, number, number] }: { position?: [number, number, number] }) {
  const fabric = useDisposable(() => new THREE.MeshPhysicalMaterial({ color: "#2a2d33", roughness: 0.88, sheen: 0.4, sheenRoughness: 0.8, sheenColor: new THREE.Color("#5b606a"), bumpMap: twillTexture(10, 1), bumpScale: 0.4 }), []);
  const frame = useDisposable(() => new THREE.MeshStandardMaterial({ color: "#16181c", roughness: 0.5, metalness: 0.55 }), []);
  const back = useDisposable(() => roundedSlab(0.5, 0.62, 0.05, 0.1), []);
  const head = useDisposable(() => roundedSlab(0.22, 0.17, 0.045, 0.06), []);
  const bolster = useDisposable(() => roundedSlab(0.07, 0.4, 0.05, 0.03), []);
  const post = useDisposable(() => new THREE.CylinderGeometry(0.014, 0.014, 0.12, 16), []);
  return (
    <group position={position}>
      <mesh geometry={back} material={fabric} position={[0, -0.27, 0]} />
      <mesh geometry={bolster} material={fabric} position={[-0.235, -0.3, 0.035]} rotation={[0, 0.25, 0]} />
      <mesh geometry={bolster} material={fabric} position={[0.235, -0.3, 0.035]} rotation={[0, -0.25, 0]} />
      <mesh geometry={post} material={frame} position={[0, 0.07, 0.01]} />
      <mesh geometry={head} material={fabric} position={[0, 0.17, -0.005]} />
    </group>
  );
}
