<template>
  <div class="card max-w-md">
    <h2 class="text-xl font-semibold mb-1">Apply for membership</h2>
    <p class="text-stone-600 mb-4">
      An admin will review your application before an account is created. This page's URL should stay unlisted.
    </p>
    <form @submit.prevent="submit" class="flex flex-col gap-3">
      <div>
        <label class="field-label">Full name</label>
        <input class="field" v-model="name" placeholder="Full name" required />
      </div>
      <div>
        <label class="field-label">Email</label>
        <input class="field" v-model="email" type="email" placeholder="Email" required />
      </div>
      <button class="btn-primary self-start mt-1" type="submit">Submit application</button>
    </form>
    <p v-if="sent" class="alert-success mt-4">Thanks — your application was submitted.</p>
  </div>
</template>

<script setup>
import { ref } from "vue";
import { api } from "../api.js";

const name = ref("");
const email = ref("");
const sent = ref(false);

async function submit() {
  await api.apply(name.value, email.value);
  sent.value = true;
}
</script>
