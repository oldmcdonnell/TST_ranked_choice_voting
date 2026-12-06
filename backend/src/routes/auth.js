import { db } from "../db.js";
import { issueLoginToken, consumeLoginToken } from "../lib/tokens.js";
import { sendMail } from "../lib/mailer.js";
import { createSession, destroySession, sessionCookieOptions } from "../lib/sessions.js";

export default async function authRoutes(app) {
  // Member requests a login link
  app.post("/api/auth/request-link", async (req, reply) => {
    const { email } = req.body || {};
    if (!email) return reply.code(400).send({ error: "email required" });

    const member = db
      .prepare("SELECT * FROM members WHERE email = ? AND active = 1")
      .get(email.toLowerCase().trim());

    // Always return the same response whether or not the email matches (and
    // regardless of whether the send itself succeeds) — this endpoint must
    // never reveal, via its status code or body, whether an address is a
    // member or whether mail is configured.
    if (member) {
      const token = issueLoginToken(member.id);
      const link = `${process.env.FRONTEND_URL}/login/verify?token=${token}`;
      try {
        await sendMail(member.email, "Your TST KY login link", `Click to log in: ${link}\n\nExpires in 15 minutes.`);
      } catch (err) {
        req.log.error({ err }, "failed to send a login-link email");
      }
    }
    return { ok: true };
  });

  // Member clicks the link — exchange token for a session
  app.post("/api/auth/verify", async (req, reply) => {
    const { token } = req.body || {};
    const memberId = token && consumeLoginToken(token);
    if (!memberId) return reply.code(400).send({ error: "invalid or expired link" });

    const session = createSession(memberId);
    reply.setCookie("sid", session.id, sessionCookieOptions(session.expiresAt));
    return { ok: true };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const sessionId = req.unsignCookie(req.cookies.sid || "").value;
    destroySession(sessionId);
    reply.clearCookie("sid", { path: "/" });
    return { ok: true };
  });
}
