"use client";
import { useRef, useState } from "react";
import { Avatar3D } from "@/features/mock-interview/components/Avatar3D";

export default function P() {
  const e = useRef(0);
  const [g, setG] = useState<"male" | "female">("female");
  const [a, setA] = useState<"speaking" | "waiting">("speaking");
  return (
    <div style={{ background: "#111", height: "100vh" }}>
      <div style={{ position: "absolute", zIndex: 5, top: 8, left: 8, display: "flex", gap: 8 }}>
        <button id="g" onClick={() => setG(g === "male" ? "female" : "male")}>{g}</button>
        <button id="a" onClick={() => setA(a === "speaking" ? "waiting" : "speaking")}>{a}</button>
      </div>
      <Avatar3D persona={{ attire: { jacket: "#000", shirt: "#fff", tie: null }, room: "office", gender: g }} agent={a} analyser={null} fallbackEnergy={e} />
    </div>
  );
}
