// Dev-only: creates a throwaway poll on the running local backend, then
// casts a batch of fake votes against it through the REAL API (not direct
// DB inserts) so this exercises the actual ballot-token issuance, hash
// chain, and tally code — not a shortcut around it.
//
// Fake voters are added to the `members` table AFTER the poll is created,
// so they never land in that poll's eligibility snapshot and never trigger
// a real notification email (routes/polls.js only emails whoever is
// already active at creation time). Their addresses use @example.com,
// which is IANA-reserved for documentation/testing and will never reach a
// real inbox even if some other code path tried to email them.
//
// Requires the backend already running (npm run dev) with
// DEV_LOGIN_ENABLED irrelevant here — this logs voters in via a real
// issued login token + /api/auth/verify, same as a real email link.
//
// Usage: node scripts/seed-fake-poll.js [voterCount]
import "dotenv/config";
import { db } from "../src/db.js";
import { newId, issueLoginToken } from "../src/lib/tokens.js";

const PORT = process.env.PORT || 8787;
const BASE = `http://localhost:${PORT}`;
const ADMIN_KEY = process.env.ADMIN_STUB_KEY;

const QUESTION = "What should we serve at the next potluck?";
const OPTIONS = ["Pizza", "Nachos", "Mystery casserole", "Just snacks, we're adults"];

function cookieFrom(res) {
  const raw = res.headers.get("set-cookie");
  if (!raw) return null;
  return raw.split(";")[0]; // "sid=<signed value>"
}

async function loginAs(memberId) {
  const token = issueLoginToken(memberId, 60);
  const res = await fetch(`${BASE}/api/auth/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) throw new Error(`verify failed: ${res.status} ${await res.text()}`);
  return cookieFrom(res);
}

async function castVote(pollId, cookie, choice) {
  const ballotRes = await fetch(`${BASE}/api/polls/${pollId}/request-ballot`, {
    method: "POST",
    headers: { cookie },
  });
  const ballot = await ballotRes.json();
  if (!ballotRes.ok) return { ok: false, step: "request-ballot", error: ballot };

  const voteRes = await fetch(`${BASE}/api/polls/${pollId}/vote`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ ballotToken: ballot.ballotToken, choice }),
  });
  const vote = await voteRes.json();
  return voteRes.ok ? { ok: true, choice } : { ok: false, step: "vote", error: vote };
}

async function main() {
  if (!ADMIN_KEY) throw new Error("ADMIN_STUB_KEY not set in backend/.env");

  const closesAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const createRes = await fetch(`${BASE}/api/admin/polls`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-admin-key": ADMIN_KEY,
      "idempotency-key": `seed-fake-poll-${Date.now()}`,
    },
    body: JSON.stringify({ question: QUESTION, options: OPTIONS, votingMethod: "single", closesAt }),
  });
  const poll = await createRes.json();
  if (!createRes.ok) throw new Error(`poll create failed: ${JSON.stringify(poll)}`);
  console.log(`Created poll ${poll.id}`);
  console.log("Notification result (sent to whoever was already active):", poll.notified);

  // Everyone already active gets a shot at voting too, via a fresh token
  // rather than needing their real email link.
  const existing = db.prepare("SELECT id, email FROM members WHERE active = 1").all();

  // Brand-new fake voters, added only now — after the eligibility snapshot
  // was taken above — so poll creation never tried to email them.
  const fakeCount = Number(process.argv[2]) || 4;
  const fakeVoters = [];
  for (let i = 1; i <= fakeCount; i++) {
    const id = newId();
    const email = `fake-voter-${i}-${Date.now()}@example.com`;
    db.prepare("INSERT INTO members (id, name, email, active) VALUES (?, ?, ?, 1)").run(id, `Fake Voter ${i}`, email);
    fakeVoters.push({ id, email });
  }

  const voters = [...existing, ...fakeVoters];
  console.log(`\nCasting ${voters.length} votes (${existing.length} existing member(s) + ${fakeVoters.length} fake)...`);

  for (const voter of voters) {
    const choice = OPTIONS[Math.floor(Math.random() * OPTIONS.length)];
    try {
      const cookie = await loginAs(voter.id);
      const result = await castVote(poll.id, cookie, choice);
      console.log(result.ok ? `  ${voter.email} -> ${choice}` : `  ${voter.email} FAILED at ${result.step}: ${JSON.stringify(result.error)}`);
    } catch (err) {
      console.log(`  ${voter.email} FAILED: ${err.message}`);
    }
  }

  const resultsRes = await fetch(`${BASE}/api/admin/polls/${poll.id}/results`, {
    headers: { "x-admin-key": ADMIN_KEY },
  });
  console.log("\nResults:");
  console.log(JSON.stringify(await resultsRes.json(), null, 2));
  console.log(`\nOpen the admin page (http://localhost:5173/admin) and look for poll ${poll.id} to see it rendered.`);
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
