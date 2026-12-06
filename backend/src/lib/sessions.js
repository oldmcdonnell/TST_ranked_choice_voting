import { nanoid } from "nanoid";
import { db } from "../db.js";

// Idle-expiry window. Members only ever need to be logged in long enough
// to cast a ballot (or finish an application/check-in) — not for weeks at
// a stretch — so this defaults short. Override via SESSION_HOURS in .env.
const SESSION_HOURS = Number(process.env.SESSION_HOURS) || 4;
const SESSION_MS = SESSION_HOURS * 60 * 60_000;

export function createSession(memberId) {
  const id = nanoid(32);
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  db.prepare("INSERT INTO sessions (id, member_id, expires_at) VALUES (?, ?, ?)").run(
    id, memberId, expiresAt
  );
  return { id, expiresAt };
}

// Returns the member_id for a valid, unexpired session belonging to a
// still-active member — or null. Also silently "touches" (extends) the
// session so active users don't get logged out mid-use, without needing a
// fixed absolute expiry.
export function getMemberFromSession(sessionId) {
  if (!sessionId) return null;
  const row = db.prepare("SELECT * FROM sessions WHERE id = ?").get(sessionId);
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
    return null;
  }
  // A member removed (active = 0) after this session was issued loses
  // access immediately, rather than keeping it until the session's own
  // idle expiry — admin "Remove" also deletes their sessions outright
  // (routes/members.js), but this check closes the gap either way (e.g.
  // if a session was created in the moment between the two).
  const member = db.prepare("SELECT active FROM members WHERE id = ?").get(row.member_id);
  if (!member || !member.active) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
    return null;
  }
  const newExpiry = new Date(Date.now() + SESSION_MS).toISOString();
  db.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").run(newExpiry, sessionId);
  return row.member_id;
}

// Same-origin deployments can keep cookies on Lax. Cross-origin production
// deployments need None so the browser sends cookies to the API.
export function sessionCookieOptions(expiresAt) {
  const production = process.env.NODE_ENV === "production";
  const sameOrigin = process.env.SAME_ORIGIN === "true";
  return {
    httpOnly: true,
    sameSite: production && !sameOrigin ? "none" : "lax",
    secure: production,
    path: "/",
    signed: true,
    expires: new Date(expiresAt),
  };
}

export function destroySession(sessionId) {
  if (sessionId) db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId);
}

// Ends every session a member currently holds (any device/browser) —
// called when an admin removes them, so access ends immediately instead
// of lingering until each session's own idle expiry.
export function destroySessionsForMember(memberId) {
  db.prepare("DELETE FROM sessions WHERE member_id = ?").run(memberId);
}

// Housekeeping — call occasionally (e.g. on server start) to clear
// long-expired/used rows instead of letting these tables grow forever.
// Covers real login sessions plus the various single-use tokens
// (magic-link logins, congregation invites, spent ballot tokens).
export function pruneExpiredSessions() {
  const now = new Date().toISOString();
  // expires_at is stored as ISO ("...T...Z"), so compare against an ISO
  // "now" — datetime('now') uses a space separator and string-compares wrong.
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  db.prepare("DELETE FROM login_tokens WHERE used = 1 OR expires_at < ?").run(now);
  db.prepare("DELETE FROM invite_tokens WHERE used = 1 OR expires_at < ?").run(now);
  // Ballot tokens stay re-votable for a 30-minute edit window (see
  // routes/polls.js), so only prune ones well past any possible window —
  // not by `used`, which no longer means "can't vote with this again".
  db.prepare("DELETE FROM ballot_tokens WHERE issued_at < datetime('now', '-1 day')").run();
  db.prepare("DELETE FROM idempotency_keys WHERE created_at < datetime('now', '-1 day')").run();
}
