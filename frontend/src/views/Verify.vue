<template>
  <div class="card">
    <h2 class="text-xl font-semibold mb-1">Verify a receipt</h2>
    <p class="text-stone-600 mb-4">
      Check that a saved receipt hash was actually counted. No login needed —
      having the hash is itself the proof it's yours.
    </p>
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="field" v-model="pollId" placeholder="Poll ID" />
      <input class="field" v-model="hash" placeholder="Receipt hash" />
      <button class="btn-primary shrink-0" @click="checkReceipt">Check receipt</button>
    </div>

    <div v-if="receiptResult" class="mt-4 text-sm">
      <p v-if="receiptResult.found" class="space-y-1">
        <span class="block">
          ✓ Found — this vote was for <strong>{{ formatChoice(receiptResult.choice) }}</strong>,
          cast at {{ formatDbTime(receiptResult.castAt) }}.
        </span>
        <span class="block" v-if="receiptResult.current">This is the ballot's current (counted) answer.</span>
        <span class="block text-red-700" v-else>
          This answer was later changed within the edit window — a newer receipt for the same
          ballot is the one that counts.
        </span>
        <span class="block">
          Chain integrity:
          <span :class="receiptResult.chain.valid ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'">
            {{ receiptResult.chain.valid ? "intact ✓" : "BROKEN — contact an admin" }}
          </span>
        </span>
      </p>
      <p v-else class="text-stone-500">Not found for this poll — double check the poll ID and hash.</p>
    </div>
    <p v-if="receiptError" class="alert-error mt-3">{{ receiptError }}</p>
  </div>

  <div class="card">
    <h3 class="text-lg font-semibold mb-1">Full recount ledger</h3>
    <p class="text-stone-600 mb-4">
      Once a poll is closed, anyone can view every vote's hash and choice
      (never who cast it) to independently recount the results.
    </p>
    <div class="flex flex-col sm:flex-row gap-2">
      <input class="field" v-model="resultsPollId" placeholder="Poll ID" />
      <button class="btn-primary shrink-0" @click="loadResults">Load public results</button>
    </div>

    <div v-if="publicResults" class="mt-4">
      <p class="font-semibold text-stone-800 mb-2">{{ publicResults.question }}</p>
      <PollResults :results="publicResults" />
      <h4 class="font-semibold mt-5 mb-2">Ledger</h4>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-stone-200 text-left text-stone-500">
              <th class="py-1 pr-3 font-medium">Hash</th>
              <th class="py-1 pr-3 font-medium">Choice</th>
              <th class="py-1 font-medium">Cast at</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in publicResults.ledger" :key="v.hash" class="border-b border-stone-100">
              <td class="py-1 pr-3"><code class="text-xs text-stone-500">{{ v.hash }}</code></td>
              <td class="py-1 pr-3">{{ formatChoice(v.choice) }}</td>
              <td class="py-1 text-stone-600">{{ formatDbTime(v.castAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p v-if="resultsError" class="alert-error mt-3">{{ resultsError }}</p>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { api } from "../api.js";
import PollResults from "../components/PollResults.vue";

// Ranked ballots come back as arrays (["B", "A"]) — show them as an order.
function formatChoice(choice) {
  return Array.isArray(choice) ? choice.join(" → ") : choice;
}
// Vote timestamps are SQLite UTC text ("YYYY-MM-DD HH:MM:SS") — mark them
// as UTC before converting, or the browser reads them as local time.
function formatDbTime(s) {
  if (!s) return "";
  const iso = /^\d{4}-\d{2}-\d{2} /.test(s) ? s.replace(" ", "T") + "Z" : s;
  return new Date(iso).toLocaleString();
}

const pollId = ref("");
const hash = ref("");
const receiptResult = ref(null);
const receiptError = ref("");

const resultsPollId = ref("");
const publicResults = ref(null);
const resultsError = ref("");

async function checkReceipt() {
  receiptError.value = "";
  receiptResult.value = null;
  if (!pollId.value || !hash.value) {
    receiptError.value = "Enter both a poll ID and a receipt hash.";
    return;
  }
  try {
    receiptResult.value = await api.verifyReceipt(pollId.value.trim(), hash.value.trim());
  } catch (err) {
    receiptError.value = err.message || "Couldn't check that receipt.";
  }
}

async function loadResults() {
  resultsError.value = "";
  publicResults.value = null;
  if (!resultsPollId.value) {
    resultsError.value = "Enter a poll ID.";
    return;
  }
  try {
    publicResults.value = await api.publicResults(resultsPollId.value.trim());
  } catch (err) {
    resultsError.value = err.message || "Couldn't load results — the poll may still be open.";
  }
}
</script>
