<template>
  <div class="card max-w-md">
    <h2 class="text-xl font-semibold mb-1">Member login</h2>
    <p class="text-stone-600 mb-4">Enter your email — we'll send a one-time login link. No password needed.</p>
    <form @submit.prevent="submit" class="flex flex-col sm:flex-row gap-2">
      <input class="field" v-model="email" type="email" placeholder="Email" required />
      <button class="btn-primary shrink-0" type="submit">Send login link</button>
    </form>
    <p v-if="sent" class="alert-success mt-4">
      If that email belongs to an approved member, a login link was sent.
      (In dev, check the backend server console/log for the mock email.)
    </p>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { api } from "../api.js";

const email = ref("");
const sent = ref(false);

async function submit() {
  await api.requestLoginLink(email.value);
  sent.value = true;
}
</script>
