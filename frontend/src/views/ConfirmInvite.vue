<template>
  <div class="card max-w-md">
    <h2 class="text-xl font-semibold mb-1">Confirm your invitation</h2>
    <p v-if="status === 'form'" class="text-stone-600 mb-4">
      You've been invited to join TST Kentucky's voting roll. Enter your name to confirm.
    </p>
    <form v-if="status === 'form'" @submit.prevent="submit" class="flex flex-col gap-3">
      <input class="field" v-model="name" placeholder="Full name" required />
      <button class="btn-primary self-start" type="submit">Confirm</button>
    </form>
    <p v-else-if="status === 'ok'" class="alert-success">
      You're confirmed and logged in.
      <router-link to="/polls" class="font-semibold underline">Go to polls</router-link>
    </p>
    <p v-else-if="status === 'error'" class="alert-error">{{ errorMessage }}</p>
    <p v-else class="text-stone-500">Loading…</p>
  </div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import { useRoute } from "vue-router";
import { api } from "../api.js";

const route = useRoute();
const status = ref("loading");
const name = ref("");
const errorMessage = ref("");

onMounted(() => {
  if (!route.query.token) {
    status.value = "error";
    errorMessage.value = "Missing invitation token.";
    return;
  }
  status.value = "form";
});

async function submit() {
  try {
    await api.confirmInvitation(route.query.token, name.value);
    status.value = "ok";
  } catch (err) {
    status.value = "error";
    errorMessage.value = err.message || "That invitation link is invalid or expired.";
  }
}
</script>
