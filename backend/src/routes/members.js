import { db } from "../db.js";
import { newId, issueLoginToken } from "../lib/tokens.js";
import { sendMail } from "../lib/mailer.js";
import { requireAdminStub } from "./admin-auth.js";
import { destroySessionsForMember } from "../lib/sessions.js";

export default async function memberRoutes(app) {
  // Public (but unlisted-URL) application form
  app.post("/api/apply", async (req, reply) => {
    const { name, email } = req.body || {};
    if (!name || !email) return reply.code(400).send({ error: "name and email required" });

    const existing = db.prepare("SELECT id FROM applicants WHERE email = ?").get(email.toLowerCase().trim());
    if (existing) return { ok: true }; // don't reveal whether it's a duplicate

    db.prepare(
      "INSERT INTO applicants (id, name, email) VALUES (?, ?, ?)"
    ).run(newId(), name.trim(), email.toLowerCase().trim());

    return { ok: true };
  });

  // Admin: view pending applications
  app.get("/api/admin/applicants", { preHandler: requireAdminStub }, async () => {
    return db.prepare("SELECT * FROM applicants WHERE status = 'pending' ORDER BY created_at ASC").all();
  });

  // Admin: approve → creates the member account + emails an activation link
  app.post("/api/admin/applicants/:id/approve", { preHandler: requireAdminStub }, async (req, reply) => {
    const applicant = db.prepare("SELECT * FROM applicants WHERE id = ?").get(req.params.id);
    if (!applicant || applicant.status !== "pending") {
      return reply.code(404).send({ error: "not found or already decided" });
    }

    const memberId = newId();
    db.prepare("INSERT INTO members (id, name, email) VALUES (?, ?, ?)").run(
      memberId, applicant.name, applicant.email
    );
    db.prepare(
      "UPDATE applicants SET status = 'approved', decided_at = datetime('now') WHERE id = ?"
    ).run(applicant.id);

    const token = issueLoginToken(memberId, 60 * 24); // 24h to activate
    const link = `${process.env.FRONTEND_URL}/login/verify?token=${token}`;
    // The member row and approved status are already committed above — a
    // failed send (mailer throws in production when unconfigured, or a
    // transient SMTP error) must not 500 this request and leave the admin
    // thinking approval itself failed. They can always fall back to the
    // normal "Member login" link request once mail is sorted, since that
    // works for any active member regardless of this email's outcome.
    let emailSent = true;
    try {
      await sendMail(applicant.email, "You're approved — activate your TST KY account", `Welcome! Activate here: ${link}`);
    } catch (err) {
      app.log.error({ err }, "failed to send a member-activation email");
      emailSent = false;
    }

    return { ok: true, memberId, emailSent };
  });

  // Admin: deny — applicant is not notified why
  app.post("/api/admin/applicants/:id/deny", { preHandler: requireAdminStub }, async (req, reply) => {
    const result = db.prepare(
      "UPDATE applicants SET status = 'denied', decided_at = datetime('now') WHERE id = ? AND status = 'pending'"
    ).run(req.params.id);
    if (result.changes === 0) return reply.code(404).send({ error: "not found or already decided" });
    return { ok: true };
  });

  // Admin: list every member, active or removed, newest first.
  app.get("/api/admin/members", { preHandler: requireAdminStub }, async () => {
    return db.prepare("SELECT id, name, email, active, created_at FROM members ORDER BY created_at DESC").all();
  });

  // Admin: remove a member's access. This deactivates rather than deletes
  // the row — their past votes stay anonymous either way (keyed only by
  // ballot token, never member_id), but poll_participation, checkins and
  // sessions all reference member_id, and this keeps that history intact
  // instead of orphaning it. A deactivated member can't log in or request a
  // new ballot; re-inviting the same email (routes/invitations.js) flips
  // active back to 1. Also ends any session they're currently holding, so
  // access stops immediately instead of lingering until that session's own
  // idle expiry (getMemberFromSession also checks `active` as a backstop).
  app.post("/api/admin/members/:id/remove", { preHandler: requireAdminStub }, async (req, reply) => {
    const result = db.prepare("UPDATE members SET active = 0 WHERE id = ? AND active = 1").run(req.params.id);
    if (result.changes === 0) return reply.code(404).send({ error: "not found or already removed" });
    destroySessionsForMember(req.params.id);
    return { ok: true };
  });
}
