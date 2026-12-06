<template>
  <div class="card">
    <h2 class="text-xl font-semibold mb-1">Check-in map</h2>
    <p class="text-stone-600 mb-4">Opt-in only — turn visibility off any time.</p>

    <label class="flex items-center gap-2 text-sm font-medium text-stone-700">
      <input type="checkbox" v-model="visible" class="h-4 w-4 rounded border-stone-300 text-brand-700 focus:ring-brand-400" />
      Show my location to other members
    </label>

    <div class="mt-3 max-w-xs">
      <label class="field-label">
        Region (optional — not used anywhere yet, just captured for later)
      </label>
      <select v-model="region" class="field">
        <option value="">Not specified</option>
        <option value="western">Western</option>
        <option value="central">Central</option>
        <option value="eastern">Eastern</option>
      </select>
    </div>

    <div class="mt-4 flex gap-2 flex-wrap">
      <button class="btn-secondary" @click="useMyLocation">Use my current location</button>
      <button class="btn-primary" @click="save">Save</button>
    </div>
    <p v-if="saved" class="alert-success mt-3">Saved.</p>
  </div>

  <div class="card">
    <div id="map" class="h-[350px] rounded-xl overflow-hidden"></div>
  </div>
</template>

<script setup>
import { ref, onMounted } from "vue";
import L from "leaflet";
import { api } from "../api.js";

const visible = ref(false);
const region = ref("");
const saved = ref(false);
let lat = null, lng = null;
let map, markersLayer;

function useMyLocation() {
  navigator.geolocation.getCurrentPosition((pos) => {
    lat = pos.coords.latitude;
    lng = pos.coords.longitude;
    map.setView([lat, lng], 11);
  });
}

async function save() {
  await api.checkin(lat, lng, visible.value, region.value || null);
  saved.value = true;
  await loadCheckins();
}

async function loadCheckins() {
  const rows = await api.checkins().catch(() => []);
  markersLayer.clearLayers();
  rows.forEach(r => {
    if (r.lat && r.lng) L.marker([r.lat, r.lng]).addTo(markersLayer).bindPopup(r.name);
  });
}

onMounted(async () => {
  map = L.map("map").setView([38.0, -84.5], 7); // rough Kentucky center
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
  await loadCheckins();
});
</script>
