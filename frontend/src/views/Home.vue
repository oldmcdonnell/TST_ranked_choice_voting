<template>
  <div class="card">
    <h1 class="text-2xl font-bold mb-2">TST Kentucky</h1>
    <p class="text-stone-600">
      Stubbed platform — check-ins, member-only accounts, and anonymous one-person-one-vote polls.
    </p>
    <p class="mt-3 text-stone-600">
      Not a member yet? <router-link to="/apply" class="text-brand-700 font-semibold hover:underline">Apply here</router-link>.
    </p>
  </div>

  <div class="card" v-if="isDev">
    <h3 class="text-lg font-semibold mb-1">Dev login (local only)</h3>
    <p class="hint mb-3">
      Only visible in <code>npm run dev</code>. Requires <code>DEV_LOGIN_ENABLED=true</code> in
      <code>backend/.env</code> — logs in as the dev admin or dev member without the
      real invite-email or admin-key flow.
    </p>
    <div class="flex flex-col gap-2 sm:max-w-sm">
      <input class="field" v-model="email" placeholder="email" />
      <input class="field" v-model="password" type="password" placeholder="password" />
      <button class="btn-primary self-start" @click="devLogin">Dev login</button>
    </div>
    <p v-if="message" class="mt-3 text-sm text-stone-600">{{ message }}</p>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { api } from "../api.js";

const isDev = import.meta.env.DEV;
const email = ref("");
const password = ref("");
const message = ref("");
const router = useRouter();

async function devLogin() {
  message.value = "";
  try {
    const res = await api.devLogin(email.value.trim(), password.value);
    if (res.role === "admin") {
      localStorage.setItem("devAdminKey", res.adminKey);
      message.value = "Logged in as dev admin — opening Admin page.";
      router.push("/admin");
    } else {
      message.value = "Logged in as dev member — opening Polls page.";
      router.push("/polls");
    }
  } catch (err) {
    message.value = err.message || "Dev login failed.";
  }
}
</script>
