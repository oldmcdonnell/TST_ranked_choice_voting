// Route-level tests for membership/member management, run in-process via
// app.inject().
import "./helpers/setup.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db.js";
import memberRoutes from "../src/routes/members.js";
import { createSession } from "../src/lib/sessions.js";
import { buildApp, createMember, ADMIN } from "./helpers/app.js";

let app;
before(async () => { app = await buildApp(memberRoutes); });
after(() => app.close());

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
