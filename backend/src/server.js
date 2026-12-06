import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import authRoutes from "./routes/auth.js";
import memberRoutes from "./routes/members.js";
import checkinRoutes from "./routes/checkins.js";
import pollRoutes from "./routes/polls.js";
import invitationRoutes from "./routes/invitations.js";
import documentRoutes from "./routes/documents.js";
import devLoginRoutes from "./routes/dev-login.js";
import { pruneExpiredSessions } from "./lib/sessions.js";

const app = Fastify({ logger: true });
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const frontendContentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

if (!process.env.SESSION_SECRET) {
  // Without a secret, @fastify/cookie silently skips signing/verifying
  // cookies at all — better to refuse to start than to run with auth
  // effectively disabled.
  console.error("Missing SESSION_SECRET in .env — refusing to start. Copy .env.example to .env first.");
  process.exit(1);
}
if (process.env.SESSION_SECRET === "change-me-dev-only") {
  app.log.warn("Using the placeholder SESSION_SECRET — fine for local dev, but set a real random value before deploying.");
}

if (process.env.NODE_ENV === "production") {
  if (!fs.existsSync(path.join(frontendRoot, "index.html"))) {
    throw new Error(`Frontend build not found at ${frontendRoot}`);
  }
}

await app.register(cors, {
  origin: process.env.FRONTEND_URL || "http://localhost:5173",
  credentials: true,
});
await app.register(cookie, {
  secret: process.env.SESSION_SECRET, // enables signed cookies (req.unsignCookie)
});

pruneExpiredSessions();

await app.register(authRoutes);
await app.register(memberRoutes);
await app.register(checkinRoutes);
await app.register(pollRoutes);
await app.register(invitationRoutes);
await app.register(documentRoutes);

if (process.env.DEV_LOGIN_ENABLED === "true") {
  app.log.warn("DEV_LOGIN_ENABLED=true — /api/dev/login is active. NEVER set this in a real deployment.");
  await app.register(devLoginRoutes);
}

app.get("/api/health", async () => ({ ok: true }));

if (process.env.NODE_ENV === "production") {
  app.setNotFoundHandler(async (req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api/")) {
      let requestPath;
      try {
        requestPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      } catch {
        return reply.code(400).send({ error: "Invalid request path" });
      }

      const relativePath = requestPath.replace(/^[/\\]+/, "");
      const filePath = path.resolve(frontendRoot, relativePath);
      if (filePath !== frontendRoot && !filePath.startsWith(frontendRoot + path.sep)) {
        return reply.code(404).send({ error: "Not found" });
      }

      try {
        const stat = await fs.promises.stat(filePath);
        if (stat.isFile()) {
          reply.type(frontendContentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream");
          reply.header("X-Content-Type-Options", "nosniff");
          reply.header(
            "Cache-Control",
            requestPath.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache"
          );
          return reply.send(fs.createReadStream(filePath));
        }
      } catch (err) {
        if (err.code !== "ENOENT" && err.code !== "ENOTDIR") throw err;
      }

      if (req.headers.accept?.includes("text/html")) {
        reply.type("text/html; charset=utf-8");
        reply.header("Cache-Control", "no-cache");
        return reply.send(fs.createReadStream(path.join(frontendRoot, "index.html")));
      }
    }
    return reply.code(404).send({ error: "Not found" });
  });
}

const port = Number(process.env.PORT) || 8787;
app.listen({ port, host: "0.0.0.0" }).catch(err => {
  app.log.error(err);
  process.exit(1);
});
