import { Router, type IRouter } from "express";
import path from "path";
import { randomBytes } from "crypto";
import { mkdirSync } from "fs";
import { logger } from "../lib/logger";

interface PairingSession {
  code: string | null;
  status: "pending" | "connected" | "failed";
  creds: unknown | null;
  clients: Set<(data: string) => void>;
}

const sessions = new Map<string, PairingSession>();

const workspaceRoot = process.cwd().endsWith(
  path.join("artifacts", "api-server"),
)
  ? path.resolve(process.cwd(), "../..")
  : process.cwd();

const sessionsDir = path.resolve(
  workspaceRoot,
  "artifacts/api-server/sessions",
);

const router: IRouter = Router();

router.post("/pair/generate", async (req, res): Promise<void> => {
  const { phone } = req.body as { phone?: string };

  if (!phone || typeof phone !== "string") {
    res.status(400).json({ error: "رقم الهاتف مطلوب" });
    return;
  }

  const cleanPhone = phone.replace(/\D/g, "");
  if (!cleanPhone || cleanPhone.length < 7) {
    res.status(400).json({ error: "رقم الهاتف غير صحيح" });
    return;
  }

  const sessionId = randomBytes(16).toString("hex");

  sessions.set(sessionId, {
    code: null,
    status: "pending",
    creds: null,
    clients: new Set(),
  });

  startPairing(sessionId, cleanPhone).catch((err: unknown) => {
    logger.error({ err, sessionId }, "Pairing failed");
    const session = sessions.get(sessionId);
    if (session) {
      session.status = "failed";
      notifyClients(sessionId, { type: "error", error: String(err) });
    }
  });

  const code = await waitForCode(sessionId, 20000);

  if (!code) {
    sessions.delete(sessionId);
    res.status(500).json({ error: "فشل في توليد كود الربط، تأكد من الرقم وحاول مجدداً" });
    return;
  }

  res.json({ sessionId, code });
});

router.get("/pair/events/:sessionId", (req, res): void => {
  const raw = req.params["sessionId"];
  const sessionId = Array.isArray(raw) ? raw[0] : raw;
  const session = sessions.get(sessionId);

  if (!session) {
    res.status(404).json({ error: "الجلسة غير موجودة" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.flushHeaders();

  const send = (data: string) => {
    res.write(`data: ${data}\n\n`);
  };

  session.clients.add(send);

  send(
    JSON.stringify({
      type: "status",
      status: session.status,
      code: session.code,
    }),
  );

  req.on("close", () => {
    session.clients.delete(send);
  });
});

router.get("/pair/status/:sessionId", async (req, res): Promise<void> => {
  const raw = req.params["sessionId"];
  const sessionId = Array.isArray(raw) ? raw[0] : raw;
  const session = sessions.get(sessionId);

  if (!session) {
    res.status(404).json({ error: "الجلسة غير موجودة" });
    return;
  }

  res.json({ sessionId, status: session.status, code: session.code });
});

router.get("/pair/creds/:sessionId", async (req, res): Promise<void> => {
  const raw = req.params["sessionId"];
  const sessionId = Array.isArray(raw) ? raw[0] : raw;
  const session = sessions.get(sessionId);

  if (!session || !session.creds) {
    res
      .status(404)
      .json({ error: "لم يتم العثور على بيانات الجلسة أو أن الاتصال لم يكتمل بعد" });
    return;
  }

  res.json({ sessionId, creds: session.creds });
});

function notifyClients(sessionId: string, data: unknown): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  const msg = JSON.stringify(data);
  for (const send of session.clients) {
    send(msg);
  }
}

async function waitForCode(
  sessionId: string,
  timeout: number,
): Promise<string | null> {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const session = sessions.get(sessionId);
    if (!session) return null;
    if (session.code) return session.code;
    if (session.status === "failed") return null;
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

async function startPairing(sessionId: string, phone: string): Promise<void> {
  const baileys = await import("@whiskeysockets/baileys");

  const makeWASocket = baileys.default ?? (baileys as unknown as { default: typeof baileys }).default;
  const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = baileys;

  const sessionDir = path.resolve(sessionsDir, sessionId);
  mkdirSync(sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);

  let version: [number, number, number];
  try {
    const result = await fetchLatestBaileysVersion();
    version = result.version;
  } catch {
    version = [2, 3000, 1023547114];
  }

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ["SM KOBY", "Chrome", "3.0.0"],
  });

  const session = sessions.get(sessionId);
  if (!session) return;

  if (!sock.authState.creds.registered) {
    const formattedPhone = phone.replace(/^\+/, "");
    try {
      const code = await sock.requestPairingCode(formattedPhone);
      session.code = code;
      notifyClients(sessionId, { type: "code", code });
    } catch (err) {
      logger.error({ err, sessionId }, "requestPairingCode failed");
      session.status = "failed";
      notifyClients(sessionId, { type: "error", error: String(err) });
      return;
    }
  }

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;
    const sess = sessions.get(sessionId);
    if (!sess) return;

    if (connection === "close") {
      const statusCode = (
        lastDisconnect?.error as { output?: { statusCode?: number } }
      )?.output?.statusCode;
      const shouldReconnect =
        statusCode !== DisconnectReason.loggedOut;

      logger.info({ sessionId, statusCode, shouldReconnect }, "Connection closed");

      if (!shouldReconnect) {
        sess.status = "failed";
        notifyClients(sessionId, { type: "status", status: "failed" });
      }
    } else if (connection === "open") {
      await saveCreds();
      sess.status = "connected";
      sess.creds = state.creds;
      notifyClients(sessionId, { type: "connected", status: "connected" });
      logger.info({ sessionId }, "WhatsApp connected successfully");
    }
  });

  sock.ev.on("creds.update", async () => {
    await saveCreds();
    const sess = sessions.get(sessionId);
    if (sess) {
      sess.creds = state.creds;
    }
  });
}

export default router;
