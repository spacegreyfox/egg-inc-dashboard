<script setup lang="ts">
import type { Archive } from '../shared/types.ts';
import { full, short } from './format.ts';
import { rewardText } from './rewards.ts';
defineProps<{ archive: Archive }>();
</script>
<template>
  <details class="panel production-details">
    <summary>
      Contract history <span class="quiet">{{ archive.runs.length }} saved runs</span>
    </summary>
    <p v-if="archive.season">
      {{ archive.season.name }} · {{ full(archive.season.points) }} CXP ·
      {{
        archive.season.target == null
          ? 'All season targets reached'
          : full(archive.season.target - archive.season.points) +
            ' CXP to ' +
            rewardText(archive.season.reward)
      }}
    </p>
    <p v-else class="quiet">Season progress needs confirmed points and matching grade targets.</p>
    <p class="quiet">
      Scores appear only for completed evaluations. Reward progress does not confirm a claim.
    </p>
    <div
      v-if="archive.runs.length"
      class="table-scroll"
      tabindex="0"
      role="region"
      aria-label="Archived contracts"
    >
      <table>
        <thead>
          <tr>
            <th>Contract</th>
            <th>Accepted</th>
            <th>Grade</th>
            <th>Goals reached</th>
            <th>Peak population</th>
            <th>CXP</th>
            <th>Replay change</th>
            <th>Teamwork</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r, i) in archive.runs" :key="i">
            <td>{{ r.name }}</td>
            <td>{{ r.accepted ? new Date(r.accepted).toLocaleString() : '—' }}</td>
            <td>{{ r.grade }}</td>
            <td>{{ r.goals ?? '—' }}</td>
            <td :title="full(r.peak)">{{ short(r.peak) }}</td>
            <td>{{ short(r.score) }}</td>
            <td>{{ short(r.change) }}</td>
            <td>{{ short(r.teamwork) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>
