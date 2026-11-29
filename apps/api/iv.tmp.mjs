import fs from "node:fs";
import WebSocket from "ws";
import { call } from "./st.tmp.mjs";
const id = fs.readFileSync("D:/claude-tmp/sid.txt", "utf8");
const A = "D:/claude-tmp/ans.txt";
try { fs.unlinkSync(A); } catch {}
const tr = await call("POST", `/aimock/sessions/${id}/interview/ticket`, { consent: { microphone: true, storeTranscript: true, camera: false } });
const ws = new WebSocket(`ws://localhost:4000/api/aimock/ws?ticket=${encodeURIComponent(tr.body.ticket)}`, { headers: { origin: "http://localhost:3000" } });
let turn = 0, speaking = false, ended = false;
const t0 = Date.now(); const say = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
ws.on("message", (d, bin) => {
  if (bin) return;
  const m = JSON.parse(String(d));
  if (m.t === "ai_text") say("INTERVIEWER: " + m.text);
  if (m.t === "ai_done") { say("(ai_done" + (m.closing ? ", CLOSING" : "") + ", latency " + JSON.stringify(m.latency) + ")"); setTimeout(() => ws.send(JSON.stringify({ t: "playback_done", turn: m.turn })), 800); }
  if (m.t === "ended") { say("ENDED " + m.reason); ended = true; }
  if (m.t === "error") say("ERROR " + JSON.stringify(m));
  if (m.t === "notice") say("NOTICE " + m.message);
});
ws.on("open", () => ws.send(JSON.stringify({ t: "hello" })));
ws.on("close", () => { say("socket closed"); process.exit(0); });
setInterval(() => {
  if (fs.existsSync(A)) {
    const txt = fs.readFileSync(A, "utf8").trim(); fs.unlinkSync(A);
    if (txt === "__END__") { say("STUDENT ends the interview"); ws.send(JSON.stringify({ t: "end" })); return; }
    say("STUDENT: " + txt);
    ws.send(JSON.stringify({ t: "turn", id: "s" + ++turn, text: txt }));
  }
}, 500);
