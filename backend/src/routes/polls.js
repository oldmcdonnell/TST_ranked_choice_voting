import { db } from "../db.js";
import {
  newId,
  issueBallotToken,
  issueLoginToken,
  getEditableBallotToken,
  markBallotTokenUsed,
  appendVote,
  verifyChain,
} from "../lib/tokens.js";
import { requireAdminStub } from "./admin-auth.js";
import { getMemberFromSession } from "../lib/sessions.js";
import { sendMail } from "../lib/mailer.js";
import { withIdempotency } from "../lib/idempotency.js";
import { parseDbTime, nowIso, formatForEmail } from "../lib/time.js";

// How long after a member's first vote they can still reopen the ballot
// and change their choice. Fixed from first vote, not reset per edit.
const BALLOT_EDIT_MINUTES = Number(process.env.BALLOT_EDIT_MINUTES) || 30;

function currentMember(req) {
  const sessionId = req.unsignCookie(req.cookies?.sid || "").value;
  return getMemberFromSession(sessionId);
}

// Any poll whose closes_at has passed is flipped to status='closed' in the
// DB, so every other check (voting, public results, missed-vote counting)
// can trust `status` alone. Called before each poll route runs (see the
// onRequest hook below) and from invitations.js. closes_at is always stored
// as ISO UTC, so a plain string comparison against an ISO "now" is correct.
export function autoClosePastDuePolls() {
  db.prepare(
    "UPDATE polls SET status = 'closed' WHERE status = 'open' AND closes_at IS NOT NULL AND closes_at <= ?"
  ).run(nowIso());
}

// Where a poll is in its lifecycle right now:
//   upcoming — created, but opens_at hasn't arrived (no ballots yet)
//   open     — inside the voting window
//   closed   — closed by an admin, or closes_at has passed
export function pollPhase(poll) {
  const now = Date.now();
  const closesAt = parseDbTime(poll.closes_at);
  if (poll.status === "closed" || (closesAt && now >= closesAt.getTime())) return "closed";
  const opensAt = parseDbTime(poll.opens_at);
  if (opensAt && now < opensAt.getTime()) return "upcoming";
  return "open";
}

// Rejects a ballot/vote request outside the poll's voting window. Returns
// true if it already sent an error reply.
function rejectIfNotVotable(poll, reply) {
  if (!poll) {
    reply.code(404).send({ error: "poll not found" });
    return true;
  }
  const phase = pollPhase(poll);
  if (phase === "upcoming") {
    reply.code(403).send({ error: `voting hasn't opened yet — opens ${poll.opens_at}` });
    return true;
  }
  if (phase === "closed") {
    reply.code(403).send({ error: "voting on this poll has closed" });
    return true;
  }
  return false;
}

// End of a ballot's edit window: BALLOT_EDIT_MINUTES after the ballot was
// issued, but never past the poll's own close time. issued_at is SQLite
// UTC text, so it must go through parseDbTime (plain new Date() reads it as
// local time and shifts the window by the server's UTC offset).
function editDeadlineMs(tokenRow, poll) {
  const deadline = parseDbTime(tokenRow.issued_at).getTime() + BALLOT_EDIT_MINUTES * 60_000;
  const closesAt = parseDbTime(poll.closes_at);
  return closesAt ? Math.min(deadline, closesAt.getTime()) : deadline;
}

function editableUntilFor(tokenRow, poll) {
  return new Date(editDeadlineMs(tokenRow, poll)).toISOString();
}

function publicPoll(r) {
  return {
    id: r.id,
    question: r.question,
    description: r.description,
    options: JSON.parse(r.options_json),
    documents: JSON.parse(r.documents_json),
    votingMethod: r.ranked_choice ? "ranked" : "single",
    required: !!r.required,
    status: r.status,
    phase: pollPhase(r),
    opensAt: r.opens_at,
    closesAt: r.closes_at,
  };
}

// Each edit within the window appends a new vote row rather than mutating
// an old one (see lib/tokens.js) — this collapses the append log down to
// one final row per ballot_token, which is what counts toward results.
// Legacy rows recorded before ballot_token existed (rare, pre-migration)
// have no token to group by, so each stands alone as its own final vote.
function latestVotesByToken(pollId) {
  const rows = db
    .prepare(
      "SELECT id, choice_json, comment, ballot_token, hash, created_at FROM votes WHERE poll_id = ? ORDER BY rowid ASC"
    )
    .all(pollId);
  const latestByKey = new Map();
  let legacyIndex = 0;
  for (const row of rows) {
    const key = row.ballot_token || `legacy-${legacyIndex++}`;
    latestByKey.set(key, row); // later iterations overwrite earlier ones for the same token
  }
  return [...latestByKey.values()];
}

// Instant-runoff over the final ballots. Ballots may rank only some
// options (partial ranking) — a ballot's vote goes to its highest-ranked
// option that hasn't been eliminated yet, or is "exhausted" (counted in
// totalVotes but not in that round) once all its ranked options are gone.
export function runIRV(ballots, options) {
  let remaining = [...options];
  const rounds = [];

  while (remaining.length > 1) {
    const counts = {};
    for (const c of remaining) counts[c] = 0;
    let activeCount = 0;

    for (const ballot of ballots) {
      const pick = ballot.find(choice => remaining.includes(choice));
      if (pick !== undefined) {
        counts[pick]++;
        activeCount++;
      }
    }

    const leader = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (activeCount === 0) {
      // No ballots at all (or all exhausted) — there is no winner. Without
      // this return, the fall-through below would hand it to whichever
      // option happens to be listed first.
      rounds.push({ counts, activeBallots: 0 });
      return { winner: null, rounds };
    }
    if (leader[1] > activeCount / 2) {
      rounds.push({ counts, activeBallots: activeCount });
      return { winner: leader[0], rounds };
    }

    // Eliminate the lowest count; ties broken by option order (documented
    // limitation — a real tie here is a policy call, not something to
    // silently resolve one specific way without an admin knowing).
    let eliminated = remaining[0];
    for (const c of remaining) {
      if (counts[c] < counts[eliminated]) eliminated = c;
    }
    // Surface ties for last place so the results show an admin that the
    // elimination was decided by option order, not by votes.
    const tiedForLast = remaining.filter(c => counts[c] === counts[eliminated]);
    rounds.push({ counts, activeBallots: activeCount, eliminated, ...(tiedForLast.length > 1 ? { tiedForLast } : {}) });
    remaining = remaining.filter(c => c !== eliminated);
  }

  return { winner: remaining[0] ?? null, rounds };
}

function computeResults(pollId) {
  const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(pollId);
  if (!poll) return null;
  const finalVotes = latestVotesByToken(pollId);

  if (poll.ranked_choice) {
    const options = JSON.parse(poll.options_json);
    const ballots = finalVotes.map(v => JSON.parse(v.choice_json));
    const { winner, rounds } = runIRV(ballots, options);
    return { pollId, method: "ranked", options, totalVotes: finalVotes.length, winner, rounds, chain: verifyChain(pollId) };
  }

  const counts = {};
  for (const v of finalVotes) {
    const choice = JSON.parse(v.choice_json);
    counts[choice] = (counts[choice] || 0) + 1;
  }
  return { pollId, method: "single", totalVotes: finalVotes.length, counts, chain: verifyChain(pollId) };
}

export default async function pollRoutes(app) {
  // Scoped to this plugin's routes only (Fastify encapsulation).
  app.addHook("onRequest", async () => {
    autoClosePastDuePolls();
  });

  // Emails every member in `recipients` ([{id, email}]) that `question` is
  // open to vote on, each with their own one-click login link valid until
  // `closes`. One broken inbox/bad address shouldn't stop the rest from
  // being notified (Promise.allSettled), but failures are logged and
  // counted rather than silently swallowed — the caller surfaces
  // { sent, failed } to the admin instead of a bare "success".
  async function notifyEligibleMembers(question, recipients, opens, closes) {
    const ttlMinutes = Math.max(1, Math.floor((closes.getTime() - Date.now()) / 60_000));
    const windowText = `Voting opens ${formatForEmail(opens.toISOString())} and closes ${formatForEmail(closes.toISOString())}.`;
    const results = await Promise.allSettled(recipients.map(m => {
      const token = issueLoginToken(m.id, ttlMinutes);
      const link = `${process.env.FRONTEND_URL}/login/verify?token=${token}`;
      return sendMail(
        m.email,
        `New vote open — ${question}`,
        `TST Kentucky has opened a new vote:\n\n  ${question}\n\n${windowText}\n\nLog in to vote: ${link}\n\nThis link works until voting closes.`
      );
    }));
    const failed = results.filter(r => r.status === "rejected");
    for (const r of failed) app.log.error({ err: r.reason }, "failed to send a vote-notification email");
    return { sent: recipients.length - failed.length, failed: failed.length };
  }

  // Admin: open a new poll — single-choice (incl. Yes/No) or ranked-choice,
  // optionally marked "required" for the missed-vote count. Snapshots the
  // currently-active membership into poll_eligible_members in the same
  // transaction, so later joins/departures can't change who this poll
  // counts as eligible.
  app.post("/api/admin/polls", { preHandler: requireAdminStub }, async (req, reply) => {
    const { question, description, options, documents, opensAt, closesAt, votingMethod, required } = req.body || {};
    if (!question || !Array.isArray(options) || options.length < 2) {
      return reply.code(400).send({ error: "question and at least 2 options required" });
    }
    if (documents !== undefined && !Array.isArray(documents)) {
      return reply.code(400).send({ error: "documents must be an array of filenames" });
    }
    if (votingMethod !== undefined && votingMethod !== "single" && votingMethod !== "ranked") {
      return reply.code(400).send({ error: 'votingMethod must be "single" or "ranked"' });
    }
    const rankedChoice = votingMethod === "ranked" ? 1 : 0;

    // Voting window. closesAt is required; opensAt defaults to "now".
    // Stored as ISO UTC so autoClosePastDuePolls' string compare is valid.
    const opens = opensAt ? new Date(opensAt) : new Date();
    const closes = closesAt ? new Date(closesAt) : null;
    if (Number.isNaN(opens.getTime())) {
      return reply.code(400).send({ error: "opensAt is not a valid date/time" });
    }
    if (!closes || Number.isNaN(closes.getTime())) {
      return reply.code(400).send({ error: "closesAt (a valid date/time) is required" });
    }
    if (closes <= opens) return reply.code(400).send({ error: "closesAt must be after opensAt" });
    if (closes.getTime() <= Date.now()) return reply.code(400).send({ error: "closesAt must be in the future" });

    // A retried/double-clicked "create poll" request replays the same
    // response instead of opening a second poll — pass an Idempotency-Key
    // header from the client to opt in. `newlyEligible` only gets set on an
    // actual creation (not a replayed/cached response), so a retry can never
    // re-notify everyone a second time.
    let newlyEligible = null;
    const result = withIdempotency(req.headers["idempotency-key"], () => {
      const id = newId();
      newlyEligible = db.transaction(() => {
        db.prepare(
          `INSERT INTO polls (id, question, description, options_json, documents_json, ranked_choice, required, opens_at, closes_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, question, description || null, JSON.stringify(options), JSON.stringify(documents || []), rankedChoice, required ? 1 : 0, opens.toISOString(), closes.toISOString());

        const eligible = db.prepare("SELECT id, email FROM members WHERE active = 1").all();
        const insertEligible = db.prepare("INSERT INTO poll_eligible_members (poll_id, member_id) VALUES (?, ?)");
        for (const m of eligible) insertEligible.run(id, m.id);
        return eligible;
      })();
      return { ok: true, id };
    });

    // Notify every member on file that voting is open — same mechanism as a
    // poll-tied invitation (routes/invitations.js), just sent to the whole
    // active roster instead of a pasted list. Skipped on a replayed
    // idempotent response (newlyEligible stays null), so a retried create
    // never double-notifies.
    let notified = null;
    if (newlyEligible && newlyEligible.length) {
      notified = await notifyEligibleMembers(question, newlyEligible, opens, closes);
    }

    return { ...result, notified };
  });

  // Admin: re-send the "voting is open" notification for an existing poll,
  // to every member who is active right now (not necessarily the exact
  // same set as the original eligibility snapshot, which is fixed for
  // missed-vote accounting — see poll_eligible_members in schema.sql).
  // This is the retry path for the "poll created, but some/all
  // notifications failed to send" case; it re-sends to everyone currently
  // eligible, including anyone already successfully notified, since
  // per-recipient delivery status isn't tracked.
  app.post("/api/admin/polls/:id/notify", { preHandler: requireAdminStub }, async (req, reply) => {
    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (!poll) return reply.code(404).send({ error: "poll not found" });
    if (pollPhase(poll) === "closed") return reply.code(400).send({ error: "this poll is already closed" });

    const recipients = db
      .prepare(
        `SELECT m.id, m.email FROM poll_eligible_members pe
         JOIN members m ON m.id = pe.member_id
         WHERE pe.poll_id = ? AND m.active = 1`
      )
      .all(poll.id);

    const closes = parseDbTime(poll.closes_at);
    const opens = parseDbTime(poll.opens_at) || new Date(poll.created_at);
    const notified = await notifyEligibleMembers(poll.question, recipients, opens, closes);
    return { ok: true, notified };
  });

  // Anyone logged in (including members who joined after the poll was
  // created): list polls that are open now or scheduled to open. Upcoming
  // ones come back with phase "upcoming" so the page can show when voting
  // starts; requesting a ballot is refused until then.
  app.get("/api/polls", async (req, reply) => {
    if (!currentMember(req)) return reply.code(401).send({ error: "login required" });
    const rows = db.prepare("SELECT * FROM polls WHERE status = 'open' ORDER BY opens_at ASC").all();
    return rows.map(publicPoll);
  });

  // Admin: every poll (any status), newest first, with how many members
  // have taken a ballot — a participation count only, never vote content.
  app.get("/api/admin/polls", { preHandler: requireAdminStub }, async () => {
    const rows = db
      .prepare(
        `SELECT p.*, (SELECT COUNT(*) FROM poll_participation pp WHERE pp.poll_id = p.id) AS participants
         FROM polls p ORDER BY p.created_at DESC`
      )
      .all();
    return rows.map(r => ({ ...publicPoll(r), participants: r.participants }));
  });

  // Member requests a ballot. This is the ONE place a member's identity
  // and the poll ever touch — it records participation, then hands back
  // an anonymous token that's used for the actual vote. The token stays
  // usable (re-votable) for BALLOT_EDIT_MINUTES from now, not single-use.
  app.post("/api/polls/:id/request-ballot", async (req, reply) => {
    const memberId = currentMember(req);
    if (!memberId) return reply.code(401).send({ error: "login required" });

    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (rejectIfNotVotable(poll, reply)) return reply;

    const already = db
      .prepare("SELECT 1 FROM poll_participation WHERE poll_id = ? AND member_id = ?")
      .get(poll.id, memberId);
    if (already) return reply.code(409).send({ error: "already voted in this poll" });

    // Record participation (non-repudiation) and issue the anonymous token
    // in the same transaction so they can't get out of sync.
    const { token, issuedAt } = db.transaction(() => {
      db.prepare(
        "INSERT INTO poll_participation (poll_id, member_id) VALUES (?, ?)"
      ).run(poll.id, memberId);
      const token = issueBallotToken(poll.id);
      const row = db.prepare("SELECT issued_at FROM ballot_tokens WHERE token = ?").get(token);
      return { token, issuedAt: row.issued_at };
    })();

    return {
      ok: true,
      ballotToken: token,
      options: JSON.parse(poll.options_json),
      votingMethod: poll.ranked_choice ? "ranked" : "single",
      editableUntil: editableUntilFor({ issued_at: issuedAt }, poll),
    };
  });

  // Reopen an existing ballot: given the token the member already holds
  // (persisted client-side), show their current choice and whether the
  // edit window is still open. Never looks anything up by member identity.
  app.get("/api/polls/:id/my-ballot", async (req, reply) => {
    const { token } = req.query || {};
    if (!token) return reply.code(400).send({ error: "token query param required" });

    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (!poll) return reply.code(404).send({ error: "poll not found" });

    const tokenRow = db.prepare("SELECT * FROM ballot_tokens WHERE token = ? AND poll_id = ?").get(token, poll.id);
    if (!tokenRow) return reply.code(404).send({ error: "ballot token not found for this poll" });

    const latest = db
      .prepare(
        "SELECT choice_json, comment, hash FROM votes WHERE poll_id = ? AND ballot_token = ? ORDER BY rowid DESC LIMIT 1"
      )
      .get(poll.id, token);

    const deadline = editDeadlineMs(tokenRow, poll);
    const editable = pollPhase(poll) === "open" && Date.now() <= deadline;

    return {
      hasVoted: !!latest,
      choice: latest ? JSON.parse(latest.choice_json) : null,
      comment: latest ? latest.comment : null,
      receiptHash: latest ? latest.hash : null,
      votingMethod: poll.ranked_choice ? "ranked" : "single",
      options: JSON.parse(poll.options_json),
      editable,
      editableUntil: new Date(deadline).toISOString(),
    };
  });

  // Vote submission — deliberately takes ONLY the ballot token, never the
  // member's session/identity, so this table can never be joined back to
  // a person. Re-submitting the same token within its edit window appends
  // a new revision rather than being rejected as "already used".
  app.post("/api/polls/:id/vote", async (req, reply) => {
    const { ballotToken, choice, comment } = req.body || {};
    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (rejectIfNotVotable(poll, reply)) return reply;

    const options = JSON.parse(poll.options_json);
    if (poll.ranked_choice) {
      if (!Array.isArray(choice) || choice.length === 0) {
        return reply.code(400).send({ error: "ranked ballot must be a non-empty ordered array of choices" });
      }
      const seen = new Set();
      for (const c of choice) {
        if (!options.includes(c)) return reply.code(400).send({ error: `invalid option: ${c}` });
        if (seen.has(c)) return reply.code(400).send({ error: "duplicate option in ranking" });
        seen.add(c);
      }
    } else if (!options.includes(choice)) {
      return reply.code(400).send({ error: "invalid choice" });
    }

    let cleanComment = null;
    if (comment !== undefined && comment !== null) {
      if (typeof comment !== "string") return reply.code(400).send({ error: "comment must be a string" });
      cleanComment = comment.trim().slice(0, 500) || null;
    }

    const tokenRow = ballotToken && getEditableBallotToken(ballotToken, poll.id, BALLOT_EDIT_MINUTES);
    if (!tokenRow) {
      return reply.code(400).send({ error: "invalid ballot token, or the edit window has closed" });
    }

    const { hash } = appendVote(poll.id, choice, cleanComment, ballotToken);
    markBallotTokenUsed(ballotToken);
    return { ok: true, receiptHash: hash, editableUntil: editableUntilFor(tokenRow, poll) };
  });

  // Admin: close a poll and get the tally
  // (Polls also close on their own at closes_at — this is for closing early.)
  app.post("/api/admin/polls/:id/close", { preHandler: requireAdminStub }, async (req, reply) => {
    const result = db.prepare("UPDATE polls SET status = 'closed' WHERE id = ?").run(req.params.id);
    if (result.changes === 0) return reply.code(404).send({ error: "poll not found" });
    return computeResults(req.params.id);
  });

  app.get("/api/admin/polls/:id/results", { preHandler: requireAdminStub }, async (req, reply) => {
    const results = computeResults(req.params.id);
    if (!results) return reply.code(404).send({ error: "poll not found" });
    return results;
  });

  // Admin: per-member count of missed REQUIRED, CLOSED polls, derived
  // purely from poll_eligible_members minus poll_participation — never
  // touches vote content, so this can't reveal how anyone voted, only
  // whether they showed up. Feeds the three-missed-vote review manually;
  // no automatic status change happens here.
  app.get("/api/admin/participation/misses", { preHandler: requireAdminStub }, async () => {
    const rows = db
      .prepare(
        `SELECT em.member_id AS memberId, m.name, m.email, COUNT(*) AS missed
         FROM poll_eligible_members em
         JOIN polls p ON p.id = em.poll_id AND p.required = 1 AND p.status = 'closed'
         JOIN members m ON m.id = em.member_id
         LEFT JOIN poll_participation pp ON pp.poll_id = em.poll_id AND pp.member_id = em.member_id
         WHERE pp.member_id IS NULL
         GROUP BY em.member_id
         ORDER BY missed DESC`
      )
      .all();
    return rows.map(r => ({ ...r, atRisk: r.missed >= 3 }));
  });

  // Anyone can verify the vote log hasn't been tampered with, without
  // seeing who voted which way.
  app.get("/api/polls/:id/verify", async (req) => {
    return verifyChain(req.params.id);
  });

  // Public: check a specific saved receipt hash against a poll. No login
  // required — possessing the hash IS the proof it's yours, same as a
  // paper voting receipt. Reveals only the choice tied to THAT hash (which
  // the voter already knows, since it's their own vote), whether it's
  // still their CURRENT vote (or was later superseded by an edit) plus
  // whether the overall chain is intact — never anything that identifies
  // who cast it.
  app.get("/api/polls/:id/verify-receipt", async (req, reply) => {
    const { hash } = req.query || {};
    if (!hash) return reply.code(400).send({ error: "hash query param required" });

    const row = db
      .prepare("SELECT choice_json, comment, ballot_token, created_at FROM votes WHERE poll_id = ? AND hash = ?")
      .get(req.params.id, hash);

    if (!row) return { found: false };

    let current = true;
    if (row.ballot_token) {
      const latest = db
        .prepare(
          "SELECT hash FROM votes WHERE poll_id = ? AND ballot_token = ? ORDER BY rowid DESC LIMIT 1"
        )
        .get(req.params.id, row.ballot_token);
      current = latest?.hash === hash;
    }

    return {
      found: true,
      choice: JSON.parse(row.choice_json),
      comment: row.comment,
      castAt: row.created_at,
      current,
      chain: verifyChain(req.params.id),
    };
  });

  // Public (once closed): the full recount ledger — every FINAL vote's
  // hash and choice (superseded edits excluded), in cast order, plus the
  // chain-integrity check over the complete append log. Gated to closed
  // polls only, so live tallies aren't visible while voting is still open.
  app.get("/api/polls/:id/public-results", async (req, reply) => {
    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (!poll) return reply.code(404).send({ error: "poll not found" });
    if (poll.status !== "closed") {
      return reply.code(403).send({ error: "results are only public once the poll is closed" });
    }

    const ledger = latestVotesByToken(poll.id).map(r => ({
      hash: r.hash,
      choice: JSON.parse(r.choice_json),
      castAt: r.created_at,
    }));

    const results = computeResults(poll.id);
    return { ...results, question: poll.question, ledger };
  });

  // Member (must be logged in): email a copy of a receipt hash to
  // themselves. Deliberately does NOT write anything to the database —
  // this only reads a hash the client already has and re-verifies it's
  // real before emailing it, so no member<->vote link is ever stored.
  app.post("/api/polls/:id/email-receipt", async (req, reply) => {
    const memberId = currentMember(req);
    if (!memberId) return reply.code(401).send({ error: "login required" });

    const { receiptHash } = req.body || {};
    if (!receiptHash) return reply.code(400).send({ error: "receiptHash required" });

    const poll = db.prepare("SELECT * FROM polls WHERE id = ?").get(req.params.id);
    if (!poll) return reply.code(404).send({ error: "poll not found" });

    const row = db
      .prepare("SELECT choice_json FROM votes WHERE poll_id = ? AND hash = ?")
      .get(poll.id, receiptHash);
    if (!row) return reply.code(400).send({ error: "that receipt hash wasn't found for this poll" });

    const member = db.prepare("SELECT email FROM members WHERE id = ?").get(memberId);
    if (!member) return reply.code(404).send({ error: "member not found" });

    await sendMail(
      member.email,
      `Your voting receipt — ${poll.question}`,
      `Keep this for your records. If there's ever a recount, this hash can be checked ` +
      `against the published results once the poll closes.\n\n` +
      `Poll: ${poll.question}\nReceipt hash: ${receiptHash}\n\n` +
      `This receipt does not reveal your identity — it only proves a vote matching this ` +
      `hash was recorded.`
    );

    return { ok: true };
  });
}
