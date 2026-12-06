<template>
  <div class="card">
    <h2 class="text-xl font-semibold mb-1">Admin</h2>
    <p class="alert-error mb-3">
      Stub auth only — this key input is a placeholder for the real FIDO2/YubiKey
      login that should gate this whole page before go-live.
    </p>
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="field" v-model="adminKey" placeholder="admin key" />
      <button class="btn-primary shrink-0" @click="loadApplicants">Load pending applicants</button>
    </div>
    <p v-if="errorMessage" class="alert-error mt-3">{{ errorMessage }}</p>
  </div>

  <div class="card flex items-center justify-between gap-3 flex-wrap" v-for="a in applicants" :key="a.id">
    <div>
      <strong class="text-stone-800">{{ a.name }}</strong>
      <span class="text-stone-500"> — {{ a.email }}</span>
    </div>
    <div class="flex gap-2">
      <button class="btn-secondary" @click="approve(a.id)">Approve</button>
      <button class="btn-danger" @click="deny(a.id)">Deny</button>
    </div>
  </div>

  <div class="card">
    <div class="flex items-center justify-between gap-3 flex-wrap mb-1">
      <h3 class="text-lg font-semibold">Members</h3>
      <button class="btn-ghost" @click="loadMembers">Refresh member list</button>
    </div>
    <p v-if="!members.length" class="text-stone-500 text-sm">No members loaded yet.</p>
    <div v-if="members.length" class="overflow-x-auto mt-2">
      <table class="w-full text-sm">
        <tr v-for="m in members" :key="m.id" class="border-b border-stone-100">
          <td class="py-1 pr-3">
            <strong class="text-stone-800">{{ m.name }}</strong>
            <span class="text-stone-500"> — {{ m.email }}</span>
          </td>
          <td class="py-1 pr-3">
            <span :class="m.active ? 'badge-open' : 'badge-closed'">{{ m.active ? "active" : "removed" }}</span>
          </td>
          <td class="py-1 text-right">
            <button v-if="m.active" class="btn-danger" @click="removeMember(m)">Remove</button>
          </td>
        </tr>
      </table>
    </div>
  </div>

  <div class="card">
    <h3 class="text-lg font-semibold mb-1">Invite new people</h3>
    <p class="text-stone-600 mb-3">
      For onboarding only — existing members are emailed automatically whenever a vote opens.
      Paste emails here (one per line, or comma-separated) to bring new people onto the roster;
      each person confirms their own email before they can vote.
    </p>
    <div class="mb-2">
      <label class="field-label">Invite for vote</label>
      <select v-model="invitePollId" class="field sm:max-w-md">
        <option value="">— general membership (link valid 30 days) —</option>
        <option v-for="p in invitablePolls" :key="p.id" :value="p.id">
          {{ p.question }} (closes {{ formatTime(p.closesAt) }})
        </option>
      </select>
    </div>
    <p v-if="invitePollId" class="hint mb-2">
      Invite links will stop working when this poll closes, and the email names the poll and its voting window.
    </p>
    <textarea v-model="invitesRaw" rows="5" class="field" placeholder="jane@example.com&#10;john@example.com"></textarea>
    <button class="btn-primary mt-3" @click="sendInvitations">Send invitations</button>
    <div v-if="inviteResults.length" class="mt-3 text-sm space-y-0.5">
      <div v-for="r in inviteResults" :key="r.email" class="text-stone-600">{{ r.email }} — {{ r.status }}</div>
    </div>

    <button class="btn-ghost mt-4" @click="loadInvitations">Refresh invitation list</button>
    <div v-if="invitations.length" class="overflow-x-auto mt-2">
      <table class="w-full text-sm">
        <tr v-for="inv in invitations" :key="inv.id" class="border-b border-stone-100">
          <td class="py-1 pr-3">{{ inv.email }}</td>
          <td class="py-1 pr-3 text-stone-600">{{ inv.status }}</td>
          <td class="py-1 text-stone-500">{{ inv.invited_at }}</td>
        </tr>
      </table>
    </div>
  </div>

  <div class="card">
    <div class="flex items-center justify-between gap-3 flex-wrap mb-1">
      <h3 class="text-lg font-semibold">Polls</h3>
      <button class="btn-ghost" @click="loadPolls">Refresh poll list</button>
    </div>
    <p v-if="!adminPolls.length" class="text-stone-500 text-sm">No polls loaded yet.</p>
    <div v-for="p in adminPolls" :key="p.id" class="border-t border-stone-100 mt-3 pt-3 first:border-t-0 first:mt-1 first:pt-0">
      <div class="flex justify-between gap-2 flex-wrap">
        <strong class="text-stone-800">{{ p.question }}</strong>
        <span :class="phaseBadgeClass(p.phase)">{{ p.phase }}</span>
      </div>
      <div class="text-sm text-stone-500 mt-1">
        {{ p.votingMethod === "ranked" ? "Ranked choice" : "Single choice" }}{{ p.required ? " · required" : "" }}
        · {{ p.participants }} {{ p.participants === 1 ? "member has" : "members have" }} voted
        <br />Opens {{ formatTime(p.opensAt) || "immediately" }} · closes {{ formatTime(p.closesAt) || "when closed manually" }}
        <br />Poll ID: <code class="text-xs bg-stone-100 rounded px-1.5 py-0.5">{{ p.id }}</code>
      </div>
      <div class="mt-2 flex gap-2 flex-wrap">
        <button class="btn-secondary" @click="toggleResults(p)">{{ pollResults[p.id] ? "Hide results" : "View results" }}</button>
        <button v-if="p.phase !== 'closed'" class="btn-secondary" @click="resendNotifications(p)">Resend notifications</button>
        <button v-if="p.phase !== 'closed'" class="btn-danger" @click="closePoll(p)">Close poll now</button>
      </div>
      <PollResults v-if="pollResults[p.id]" :results="pollResults[p.id]" class="mt-3" />
    </div>
  </div>

  <div class="card">
    <h3 class="text-lg font-semibold mb-1">Create a vote</h3>
    <p class="hint mb-3">Every current member gets emailed a one-click login link as soon as this is created.</p>

    <input class="field" v-model="question" placeholder="Question" />

    <div v-for="(opt, i) in options" :key="i" class="mt-2 flex gap-2">
      <input class="field" v-model="options[i]" :placeholder="`Option ${i + 1}`" />
      <button class="btn-ghost shrink-0" @click="removeOption(i)" :disabled="options.length <= 2" title="Remove option">✕</button>
    </div>
    <button class="btn-ghost mt-2" @click="addOption">Add option</button>

    <div class="mt-4 flex gap-4 flex-wrap">
      <label class="text-sm">
        <span class="field-label">Voting opens</span>
        <input type="datetime-local" v-model="opensAt" class="field" />
        <span class="hint block mt-1">Leave blank to open immediately</span>
      </label>
      <label class="text-sm">
        <span class="field-label">Voting closes (required)</span>
        <input type="datetime-local" v-model="closesAt" class="field" />
        <span class="hint block mt-1">The poll closes itself at this time</span>
      </label>
    </div>

    <details class="mt-4 border-t border-stone-100 pt-3">
      <summary class="text-sm font-semibold text-stone-700 cursor-pointer select-none">More options</summary>

      <textarea
        v-model="description"
        rows="3"
        class="field mt-3"
        placeholder="Optional blurb: give voters context on what's being decided"
      ></textarea>

      <div class="flex gap-4 mt-3 text-sm">
        <label class="flex items-center gap-1.5">
          <input type="radio" value="single" v-model="votingMethod" class="text-brand-700 focus:ring-brand-400" /> Single choice (use this for Yes/No too)
        </label>
        <label class="flex items-center gap-1.5">
          <input type="radio" value="ranked" v-model="votingMethod" class="text-brand-700 focus:ring-brand-400" /> Ranked choice
        </label>
      </div>
      <label class="flex items-center gap-1.5 mt-2 text-sm">
        <input type="checkbox" v-model="required" class="rounded text-brand-700 focus:ring-brand-400" /> Required (counts toward the missed-vote rule)
      </label>

      <div class="mt-4 border-t border-stone-100 pt-3">
        <strong class="text-stone-700">Reference documents</strong>
        <p class="hint mt-1 mb-2">
          Stubbed: drop files into <code>backend/data/documents/</code>, then refresh the list
          and check the ones voters should see for this poll.
        </p>
        <button class="btn-ghost" @click="loadDocuments">Refresh document list</button>
        <div v-if="availableDocuments.length" class="mt-2 space-y-1">
          <label v-for="doc in availableDocuments" :key="doc" class="flex items-center gap-1.5 text-sm">
            <input type="checkbox" :value="doc" v-model="selectedDocuments" class="rounded text-brand-700 focus:ring-brand-400" /> {{ doc }}
          </label>
        </div>
        <p v-else class="hint mt-1">No documents in the folder yet.</p>
      </div>
    </details>

    <div>
      <!-- Disabled while a create request is in flight, so a double-click
           can't fire a second request (the idempotency key below is the
           backstop if one gets through anyway). -->
      <button class="btn-primary mt-4" @click="createPoll" :disabled="creatingPoll">
        {{ creatingPoll ? "Creating…" : "Create vote" }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from "vue";
import { api } from "../api.js";
import PollResults from "../components/PollResults.vue";

const adminKey = ref("");
onMounted(() => {
  const devKey = localStorage.getItem("devAdminKey");
  if (devKey) {
    adminKey.value = devKey;
    loadPolls();
  }
});
const applicants = ref([]);
const members = ref([]);
const question = ref("");
const description = ref("");
const votingMethod = ref("single");
const required = ref(false);
const options = ref(["", ""]); // start with 2 blank options — minimum needed for a poll
const availableDocuments = ref([]);
const selectedDocuments = ref([]);
const invitesRaw = ref("");
const inviteResults = ref([]);
const invitations = ref([]);
const errorMessage = ref("");
const opensAt = ref("");   // datetime-local string, in the admin's own timezone
const closesAt = ref("");
const adminPolls = ref([]);
const pollResults = reactive({}); // poll id → results object, when expanded
const invitePollId = ref("");
const invitablePolls = computed(() => adminPolls.value.filter(p => p.phase !== "closed" && p.closesAt));

function formatTime(iso) {
  return iso ? new Date(iso).toLocaleString() : "";
}
function phaseBadgeClass(phase) {
  return phase === "open" ? "badge-open" : phase === "upcoming" ? "badge-upcoming" : "badge-closed";
}
// datetime-local gives "YYYY-MM-DDTHH:MM" with no zone; new Date() reads it
// as the admin's local time, and toISOString() sends it to the backend as UTC.
function toIso(local) {
  return local ? new Date(local).toISOString() : undefined;
}

async function loadPolls() {
  errorMessage.value = "";
  try {
    adminPolls.value = await api.adminPolls(adminKey.value);
  } catch (err) {
    friendlyError(err);
  }
}
async function toggleResults(p) {
  if (pollResults[p.id]) {
    delete pollResults[p.id];
    return;
  }
  errorMessage.value = "";
  try {
    pollResults[p.id] = await api.adminPollResults(adminKey.value, p.id);
  } catch (err) {
    friendlyError(err);
  }
}
async function closePoll(p) {
  if (!confirm(`Close "${p.question}" now? Members won't be able to vote or change their votes after this.`)) return;
  errorMessage.value = "";
  try {
    pollResults[p.id] = await api.adminClosePoll(adminKey.value, p.id);
    await loadPolls();
  } catch (err) {
    friendlyError(err);
  }
}
// Retry path for "some/all of the original notification emails failed" —
// re-sends to everyone currently eligible and active, including anyone
// already successfully notified (per-recipient delivery isn't tracked).
async function resendNotifications(p) {
  errorMessage.value = "";
  try {
    const { notified } = await api.adminNotifyPoll(adminKey.value, p.id);
    if (!notified) {
      alert("No active members to notify.");
    } else {
      alert(
        notified.failed > 0
          ? `${notified.sent} sent, ${notified.failed} still failed.`
          : `Notified ${notified.sent} member${notified.sent === 1 ? "" : "s"}.`
      );
    }
  } catch (err) {
    friendlyError(err);
  }
}

// One Idempotency-Key per poll draft: reused for every click/retry until the
// poll is actually created, then replaced so the next poll gets a fresh one.
// The backend (lib/idempotency.js) returns the first result for a repeated
// key instead of creating a duplicate poll.
function newPollKey() {
  return `poll-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
const pollIdempotencyKey = ref(newPollKey());
const creatingPoll = ref(false);

function addOption() {
  options.value.push("");
}
function removeOption(i) {
  if (options.value.length <= 2) return; // a poll needs at least 2 options
  options.value.splice(i, 1);
}

function friendlyError(err) {
  // Same message the backend sends for a missing/wrong key — surface it
  // plainly rather than letting it fall through as an unhandled rejection.
  errorMessage.value = err.message === "admin auth required (stub)"
    ? "Admin key missing or incorrect — check the field above."
    : (err.message || "Something went wrong.");
}

async function loadApplicants() {
  errorMessage.value = "";
  try {
    applicants.value = await api.adminApplicants(adminKey.value);
  } catch (err) {
    friendlyError(err);
  }
}
async function approve(id) {
  errorMessage.value = "";
  try {
    const res = await api.adminApprove(adminKey.value, id);
    await loadApplicants();
    if (res.emailSent === false) {
      alert("Approved, but the activation email failed to send. They can still use \"Member login\" to request a link once email is sorted.");
    }
  } catch (err) {
    friendlyError(err);
  }
}
async function deny(id) {
  errorMessage.value = "";
  try {
    await api.adminDeny(adminKey.value, id);
    await loadApplicants();
  } catch (err) {
    friendlyError(err);
  }
}
async function loadMembers() {
  errorMessage.value = "";
  try {
    members.value = await api.adminMembers(adminKey.value);
  } catch (err) {
    friendlyError(err);
  }
}
async function removeMember(m) {
  if (!confirm(`Remove ${m.name} (${m.email})? They won't be able to log in or vote again until re-invited.`)) return;
  errorMessage.value = "";
  try {
    await api.adminRemoveMember(adminKey.value, m.id);
    await loadMembers();
  } catch (err) {
    friendlyError(err);
  }
}
async function sendInvitations() {
  errorMessage.value = "";
  const emails = invitesRaw.value
    .split(/[\n,]/)
    .map(s => s.trim())
    .filter(Boolean);
  if (!emails.length) return;
  try {
    const res = await api.adminSendInvitations(adminKey.value, emails, invitePollId.value);
    inviteResults.value = res.results;
    invitesRaw.value = "";
    await loadInvitations();
  } catch (err) {
    friendlyError(err);
  }
}
async function loadInvitations() {
  errorMessage.value = "";
  try {
    invitations.value = await api.adminInvitations(adminKey.value);
  } catch (err) {
    friendlyError(err);
  }
}
async function loadDocuments() {
  errorMessage.value = "";
  try {
    availableDocuments.value = await api.adminDocuments(adminKey.value);
  } catch (err) {
    friendlyError(err);
  }
}
async function createPoll() {
  if (creatingPoll.value) return; // a request is already in flight
  errorMessage.value = "";
  creatingPoll.value = true;
  try {
    const cleanOptions = options.value.map(o => o.trim()).filter(Boolean);
    if (!question.value.trim()) {
      errorMessage.value = "Enter a question first.";
      return;
    }
    if (cleanOptions.length < 2) {
      errorMessage.value = "Enter at least 2 non-empty options.";
      return;
    }
    if (!closesAt.value) {
      errorMessage.value = "Set when voting closes.";
      return;
    }
    const res = await api.adminCreatePoll(
      adminKey.value,
      pollIdempotencyKey.value,
      question.value.trim(),
      cleanOptions,
      description.value.trim(),
      selectedDocuments.value,
      votingMethod.value,
      required.value,
      toIso(opensAt.value),
      toIso(closesAt.value)
    );
    question.value = "";
    description.value = "";
    options.value = ["", ""];
    selectedDocuments.value = [];
    votingMethod.value = "single";
    required.value = false;
    opensAt.value = "";
    closesAt.value = "";
    await loadPolls();
    // Poll exists now — the next draft needs its own key
    pollIdempotencyKey.value = newPollKey();
    // notified is null when there was no one to email (no active members
    // yet) — not an error, just nothing to report.
    if (!res.notified) {
      alert("Vote created — no active members to email yet.");
    } else {
      const { sent, failed } = res.notified;
      alert(
        failed > 0
          ? `Vote created, but ${failed} of ${sent + failed} notification emails failed to send. Use "Resend notifications" on this vote below once that's sorted out.`
          : `Vote created — ${sent} member${sent === 1 ? "" : "s"} emailed.`
      );
    }
  } catch (err) {
    // Keep the same key: retrying this draft after a failure (e.g. the
    // response was lost but the poll was created) must not duplicate it.
    friendlyError(err);
  } finally {
    creatingPoll.value = false;
  }
}
</script>
