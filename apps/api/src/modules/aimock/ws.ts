import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { WebSocketServer } from "ws";
import { config } from "../../config";
import { runWithTenant } from "../../db/context";
import { Room } from "./interview";

/**
 * WebSocket transport for the interview room. The browser cannot send the session cookie to the API host from the
 * deployed web origin (Vercel does not proxy WebSockets, so the socket goes straight to the API host), therefore the
 * socket is authorised by a short-lived, single-use ticket that the authenticated REST API issues for ONE session.
 */

export const WS_PATH = "/api/aimock/ws";
const AUD = "aimock-ws";
const used = new Map<string, number>();

export interface TicketClaims { sid: string; uid: string; tid: string }

export function signTicket(c: TicketClaims): string {
  return jwt.sign(c, config.jwtSecret, { audience: AUD, expiresIn: 120, jwtid: randomUUID() });
}

export function verifyTicket(token: string): TicketClaims | null {
  try {
    const p = jwt.verify(token, config.jwtSecret, { audience: AUD }) as jwt.JwtPayload & TicketClaims;
    if (!p.jti || used.has(p.jti)) return null;
    used.set(p.jti, Date.now());
    for (const [k, t] of used) if (Date.now() - t > 5 * 60_000) used.delete(k);
    return { sid: p.sid, uid: p.uid, tid: p.tid };
  } catch {
    return null;
  }
}

export function attachInterviewSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? "", "http://x");
    if (url.pathname !== WS_PATH) return; // other upgrade handlers (none today) may take it
    const origin = req.headers.origin;
    const reject = (code: number, msg: string) => {
      socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (origin && origin !== config.webOrigin) return reject(403, "Forbidden");
    const claims = verifyTicket(url.searchParams.get("ticket") ?? "");
    if (!claims) return reject(401, "Unauthorized");
    wss.handleUpgrade(req, socket, head, (ws) => {
      const room = new Room({ ws, sessionId: claims.sid, userId: claims.uid, tenantId: claims.tid });
      ws.on("message", (data, isBinary) => void runWithTenant(claims.tid, () => room.onMessage(data, isBinary)));
      ws.on("close", () => void runWithTenant(claims.tid, () => room.onClose()).catch(() => undefined));
      ws.on("error", () => ws.close());
    });
  });
  return wss;
}
