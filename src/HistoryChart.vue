<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue';
import { Chart, LineController, LineElement, PointElement, LinearScale, Tooltip, Filler } from 'chart.js';
import type { HistoryPoint } from '../shared/types.ts';
import {
  trendData,
  populationScale,
  populationTick,
  observationWindow,
  largestObservationGap,
  type TrendDatum,
  type HistoryLine,
} from './chart-data.ts';
import { short, full, duration } from './format.ts';

Chart.register(LineController, LineElement, PointElement, LinearScale, Tooltip, Filler);
const props = withDefaults(
  defineProps<{
    overview?: boolean;
    points?: HistoryPoint[];
    series?: HistoryLine[];
    label: string;
    unit: string;
    metricKey: string;
  }>(),
  { points: () => [] },
);
const canvas = ref<HTMLCanvasElement>();
const lines = computed(
  () => props.series ?? [{ id: 'primary', label: props.label, color: '#bdeb97', points: props.points }],
);
const datasets = computed(() =>
  lines.value.map((line) => ({ ...line, data: trendData(line.points, props.metricKey) })),
);
const hasGaps = computed(() => datasets.value.some((line) => line.data.some((p) => p.gapBefore)));
const rate = computed(() => props.metricKey === 'rate');
const population = computed(() => props.metricKey === 'population');
const allPoints = computed(() => lines.value.flatMap((line) => line.points));
const scale = computed(() => (population.value ? populationScale(allPoints.value) : undefined));
const window = computed(() => observationWindow(allPoints.value));
const largestGap = computed(() =>
  Math.max(0, ...lines.value.map((line) => largestObservationGap(line.points))),
);
const observations = computed(() => lines.value.reduce((n, line) => n + line.points.length, 0));
// Chart.js resolves scriptable colours for each point. Cache the fill for this plot size.
let gradient: CanvasGradient | undefined,
  gradientKey = '';
let chart: Chart<'line', TrendDatum[]> | undefined;
function render() {
  chart?.destroy();
  gradient = undefined;
  if (!canvas.value) return;
  chart = new Chart(canvas.value, {
    type: 'line',
    data: {
      datasets: datasets.value.map((line) => ({
        label: line.label,
        data: line.data,
        parsing: false,
        clip: 8,
        borderColor: line.color,
        backgroundColor: ({ chart }) => {
          if (props.series || !chart.chartArea) return 'transparent';
          const { top, bottom } = chart.chartArea;
          const key = [top, bottom, chart.currentDevicePixelRatio].join(':');
          if (gradient && key === gradientKey) return gradient;
          const fill = chart.ctx.createLinearGradient(0, top, 0, bottom);
          fill.addColorStop(0, 'rgba(180,232,132,0.28)');
          fill.addColorStop(1, 'rgba(180,232,132,0.015)');
          gradientKey = key;
          gradient = fill;
          return fill;
        },
        fill: !props.series,
        borderWidth: props.overview ? 3 : 2,
        pointRadius: (ctx) => {
          const i = ctx.dataIndex;
          if (!props.overview) return line.points.length < 120 ? 3 : 1;
          return i === line.data.length - 1 || (line.data[i - 1]?.y == null && line.data[i + 1]?.y == null)
            ? 4
            : 0;
        },
        pointStyle: line.pointStyle ?? 'circle',
        pointBackgroundColor: line.color,
        pointHoverRadius: 5,
        pointHitRadius: 8,
        spanGaps: false,
        tension: 0,
        segment: {
          borderDash: (context) => (line.data[context.p1DataIndex]?.gapBefore ? [7, 5] : undefined),
        },
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: 'nearest' },
      plugins: {
        tooltip: {
          backgroundColor: '#22303c',
          padding: 12,
          displayColors: false,
          callbacks: {
            title: (items) => new Date(Number(items[0]?.parsed.x)).toLocaleString(),
            label: (context) => {
              const p = (context.raw as TrendDatum).original;
              return `${props.series ? context.dataset.label + ': ' : ''}${full(p?.value)} ${props.unit} · ${p?.source}${p?.origin === 'backup' ? ' · game backup' : p?.origin === 'coop' ? ' · co-op' : ''}${p?.timeBasis === 'checked' ? ' · check time' : ''}`;
            },
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          ...(population.value || rate.value ? window.value : {}),
          grid: { drawOnChartArea: false, color: '#4b5e68' },
          border: { display: false },
          ticks: {
            color: '#ccd6de',
            font: (ctx) => ({ size: ctx.chart.width < 600 ? 12 : props.overview ? 17 : 14 }),
            padding: 8,
            maxRotation: 0,
            maxTicksLimit: props.overview ? 5 : 6,
            callback: (v) =>
              new Date(Number(v)).toLocaleString(
                undefined,
                window.value && window.value.max - window.value.min < 86400000
                  ? {
                      hour: '2-digit',
                      minute: '2-digit',
                      ...(window.value.max - window.value.min < 600000 ? { second: '2-digit' } : {}),
                    }
                  : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
              ),
          },
        },
        y: {
          ...(rate.value ? { beginAtZero: true } : {}),
          ...(scale.value ? { min: scale.value.min, max: scale.value.max } : {}),
          grid: { color: '#50606c', drawTicks: false },
          border: { display: false, dash: [2, 6] },
          ticks: {
            color: '#ccd6de',
            font: (ctx) => ({ size: ctx.chart.width < 600 ? 12 : props.overview ? 17 : 14 }),
            padding: 10,
            maxTicksLimit: props.overview ? 3 : population.value ? 7 : 5,
            ...(scale.value ? { stepSize: scale.value.stepSize } : {}),
            callback: (v) =>
              scale.value ? populationTick(Number(v), scale.value.stepSize) : short(Number(v)),
          },
        },
      },
    },
  });
}
onMounted(render);
watch(() => [props.points, props.series, props.label, props.unit, props.metricKey], render);
onBeforeUnmount(() => chart?.destroy());
</script>

<template>
  <div class="chart-wrap">
    <canvas
      ref="canvas"
      role="img"
      :aria-label="`${label} history, ${observations} observations. Lines connect observations within a farm run; dashed lines mark collection gaps. Exact values are available in History.`"
    ></canvas>
  </div>
  <p v-if="!overview && (population || rate)" class="population-sampling-note">
    {{ observations }} saved readings.
    <template v-if="largestGap >= 300000"
      >Largest space between readings: {{ duration(largestGap / 1000) }}. </template
    >Only saved readings are plotted; missing readings are not filled in.
  </p>
  <div v-if="!overview || hasGaps" class="trend-legend">
    <template v-if="series"
      ><span v-for="line in lines" :key="line.id"
        ><i :style="{ borderColor: line.color }"></i>{{ line.label }}</span
      ></template
    ><span v-else><i></i>Recorded trend</span><span v-if="hasGaps"><i class="gap"></i>Collection gap</span
    ><span class="trend-unit">{{ unit }}</span>
  </div>
</template>
