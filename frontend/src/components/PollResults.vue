<template>
  <!-- Renders the output of computeResults() in backend/src/routes/polls.js,
       for both single-choice and ranked (instant-runoff) polls. Used by the
       admin page and the public Verify page. -->
  <div>
    <p class="text-sm text-stone-600 mb-3">
      <strong class="text-stone-800">{{ results.totalVotes }}</strong>
      {{ results.totalVotes === 1 ? "ballot" : "ballots" }} counted ·
      Chain integrity:
      <span :class="results.chain.valid ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'">
        {{ results.chain.valid ? "intact ✓" : "BROKEN — contact an admin" }}
      </span>
    </p>

    <!-- Single choice: one bar per option -->
    <template v-if="results.method === 'single'">
      <p v-if="results.totalVotes === 0" class="text-stone-500 text-sm">No votes yet.</p>
      <div v-for="[opt, n] in singleRows" :key="opt" class="mb-2.5">
        <div class="flex justify-between text-sm mb-1">
          <span class="text-stone-700">{{ opt }}</span>
          <span class="text-stone-500">{{ n }} ({{ pct(n, results.totalVotes) }})</span>
        </div>
        <div class="bg-stone-200 rounded-full h-2">
          <div class="bg-brand-700 h-2 rounded-full transition-all" :style="{ width: pct(n, results.totalVotes) }"></div>
        </div>
      </div>
    </template>

    <!-- Ranked choice: winner + round-by-round instant-runoff table -->
    <template v-else>
      <p class="text-sm mb-3">
        Winner:
        <strong v-if="results.winner" class="text-stone-800">{{ results.winner }}</strong>
        <span v-else class="text-stone-500">none (no ballots)</span>
      </p>
      <div v-if="results.rounds && results.rounds.length" class="overflow-x-auto">
        <table class="border-collapse text-sm min-w-full">
          <thead>
            <tr>
              <th class="text-left px-2 py-1 text-stone-500 font-medium">Option</th>
              <th v-for="(r, i) in results.rounds" :key="i" class="text-right px-2 py-1 text-stone-500 font-medium">Round {{ i + 1 }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="opt in rankedOptions" :key="opt" class="border-t border-stone-100">
              <td class="px-2 py-1" :class="opt === results.winner ? 'font-bold text-stone-800' : 'text-stone-700'">{{ opt }}</td>
              <td v-for="(r, i) in results.rounds" :key="i" class="text-right px-2 py-1">
                <template v-if="opt in r.counts">
                  <span :class="r.eliminated === opt ? 'line-through text-red-700' : 'text-stone-700'">
                    {{ r.counts[opt] }}
                  </span>
                </template>
                <span v-else class="text-stone-300">—</span>
              </td>
            </tr>
            <tr class="border-t border-stone-100 text-stone-500">
              <td class="px-2 py-1">Exhausted ballots</td>
              <td v-for="(r, i) in results.rounds" :key="i" class="text-right px-2 py-1">
                {{ results.totalVotes - r.activeBallots }}
              </td>
            </tr>
          </tbody>
        </table>
        <p class="hint mt-2">
          Each round, the option with the fewest votes (struck through) is eliminated and its
          ballots move to their next-ranked choice. "Exhausted" ballots ranked no remaining option.
        </p>
        <p v-for="(r, i) in tieRounds" :key="'t' + i" class="text-xs text-red-700 mt-1">
          Round {{ r.round }}: {{ r.tiedForLast.join(", ") }} tied for last — {{ r.eliminated }}
          was eliminated by option order, not by votes. Admins should review.
        </p>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({ results: { type: Object, required: true } });

function pct(n, total) {
  return total ? `${Math.round((n / total) * 100)}%` : "0%";
}

const singleRows = computed(() =>
  Object.entries(props.results.counts || {}).sort((a, b) => b[1] - a[1])
);

// Options in the order they were listed on the poll (falls back to the
// first round's keys for results returned before `options` was included).
const rankedOptions = computed(
  () => props.results.options || Object.keys(props.results.rounds?.[0]?.counts || {})
);

const tieRounds = computed(() =>
  (props.results.rounds || [])
    .map((r, i) => ({ ...r, round: i + 1 }))
    .filter(r => r.tiedForLast)
);
</script>
