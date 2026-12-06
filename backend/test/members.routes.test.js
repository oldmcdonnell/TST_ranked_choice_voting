// Route-level tests for membership/member management, run in-process via
// app.inject().
import "./helpers/setup.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db.js";
import memberRoutes from "../src/routes/members.js";
import { createSession } from "../src/lib/sessions.js";
import { buildApp, createMember, ADMIN } from "./helpers/app.js";
import { newId } from "../src/lib/tokens.js";

let app;
before(async () => { app = await buildApp(memberRoutes); });
after(() => app.close());

function createApplicant(email) {
  const id = newId();
  db.prepare("INSERT INTO applicants (id, name, email) VALUES (?, ?, ?)").run(id, "Test Applicant", email);
  return id;
}

test("approving an applicant creates an active member and reports the activation email sent", async () => {
  const applicantId = createApplicant(`${newId()}@test.local`);

  const res = await app.inject({ method: "POST", url: `/api/admin/applicants/${applicantId}/approve`, headers: ADMIN });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.equal(body.emailSent, true);

  const member = db.prepare("SELECT active FROM members WHERE id = ?").get(body.memberId);
  assert.equal(member.active, 1);
});

test("approval still succeeds (member created) even when the activation email fails to send", async () => {
  // Mirrors the real failure mode: mailer.js throws when GMAIL_USER/
  // GMAIL_APP_PASSWORD are unset AND NODE_ENV is "production" (setup.js
  // deletes both env vars for every test, so flipping NODE_ENV alone is
  // enough to hit that path without mocking the module).
  const applicantId = createApplicant(`${newId()}@test.local`);
  process.env.NODE_ENV = "production";
  let res;
  try {
    res = await app.inject({ method: "POST", url: `/api/admin/applicants/${applicantId}/approve`, headers: ADMIN });
  } finally {
    delete process.env.NODE_ENV;
  }

  assert.equal(res.statusCode, 200, res.body); // must not 500 — the member row is already committed
  assert.equal(res.json().emailSent, false);

  const applicant = db.prepare("SELECT status FROM applicants WHERE id = ?").get(applicantId);
  assert.equal(applicant.status, "approved");
});

test("removing a member deactivates them and ends their current session", async () => {
  const memberId = createMember();
  createSession(memberId);

  const res = await app.inject({
    method: "POST", url: `/api/admin/members/${memberId}/remove`, headers: ADMIN,
  });
  assert.equal(res.statusCode, 200, res.body);

  const member = db.prepare("SELECT active FROM members WHERE id = ?").get(memberId);
  assert.equal(member.active, 0);

  // That member's existing session cookie no longer gets them anywhere:
  // GET /api/admin/members isn't member-gated, so check via the shared
  // session table directly (route-level coverage for member-only routes
  // lives in polls.routes.test.js).
  assert.equal(db.prepare("SELECT 1 FROM sessions WHERE member_id = ?").get(memberId), undefined);
});

test("removing an already-removed (or unknown) member is a 404", async () => {
  const memberId = createMember({ active: 0 });
  const res = await app.inject({ method: "POST", url: `/api/admin/members/${memberId}/remove`, headers: ADMIN });
  assert.equal(res.statusCode, 404);

  const res2 = await app.inject({ method: "POST", url: "/api/admin/members/no-such-id/remove", headers: ADMIN });
  assert.equal(res2.statusCode, 404);
});

test("removing a member requires the admin key", async () => {
  const memberId = createMember();
  const res = await app.inject({ method: "POST", url: `/api/admin/members/${memberId}/remove` });
  assert.equal(res.statusCode, 401);
});
