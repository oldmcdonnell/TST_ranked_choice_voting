<template>
  <div class="card max-w-md">
    <h2 class="text-xl font-semibold mb-1">Logging you in…</h2>
    <p v-if="status === 'ok'" class="alert-success">
      You're logged in.
      <router-link to="/polls" class="font-semibold underline">Go to polls</router-link>
    </p>
    <p v-else-if="status === 'error'" class="alert-error">
      That link is invalid or expired — request a new one from the login page.
    </p>
    <p v-else class="text-stone-500">Verifying…</p>
  </div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import { useRoute } from "vue-router";
import { api } from "../api.js";

const route = useRoute();
const status = ref("loading");

onMounted(async () => {
  try {
    await api.verifyLogin(route.query.token);
    status.value = "ok";
  } catch {
    status.value = "error";
  }
});
</script>
