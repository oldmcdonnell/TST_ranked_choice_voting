<template>
  <div class="min-h-screen flex flex-col">
    <header class="border-b border-black/5 bg-white/70 backdrop-blur sticky top-0 z-10">
      <div class="max-w-3xl mx-auto px-4 sm:px-6 py-4">
        <div class="flex items-center justify-between gap-4 flex-wrap">
          <router-link to="/" class="font-serif text-xl font-bold text-brand-800 tracking-tight">
            TST Kentucky
          </router-link>
          <nav class="flex items-center gap-1 flex-wrap text-sm">
            <router-link
              v-for="link in links"
              :key="link.to"
              :to="link.to"
              class="rounded-md px-3 py-1.5 font-medium text-stone-600 hover:bg-brand-50 hover:text-brand-800 transition-colors"
              exact-active-class="!bg-brand-700 !text-white"
            >
              {{ link.label }}
            </router-link>
          </nav>
        </div>
      </div>
    </header>

    <main class="max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex-1">
      <router-view />
    </main>

    <footer class="text-center text-xs text-stone-400 py-6">
      TST Kentucky — member-only polling
    </footer>
  </div>
</template>

<script setup>
const links = [
  { to: "/", label: "Home" },
  { to: "/checkin", label: "Check-In Map" },
  { to: "/polls", label: "Polls" },
  { to: "/verify", label: "Verify a Vote" },
  { to: "/login", label: "Member Login" },
  { to: "/admin", label: "Admin" },
];
</script>
