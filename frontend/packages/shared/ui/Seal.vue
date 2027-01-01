<script setup lang="ts">
import { computed, useId } from 'vue'
import { t as tr } from '../locales/zh-CN'
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const props = withDefaults(
  defineProps<{
    variant?: 'logo' | 'stamp'
    size?: number
    text?: string
    animate?: boolean
    once?: string
  }>(),
  { variant: 'logo', size: 88 },
)
const id = 'ink-' + useId(),
  key = 'stamp_' + props.once
const stamp = props.variant === 'stamp'
const play = props.animate && !sessionStorage.getItem(key) && !reduced.matches
if (props.animate) sessionStorage.setItem(key, '1')
const chars = computed(() => Array.from(props.text?.trim() || (props.size < 40 ? tr('ui.logo') : tr('welcome.shopName'))).slice(0, props.size < 40 ? 2 : 4))
</script>
<template>
  <span
    class="seal"
    aria-hidden="true"
    :class="{ stamp, play }"
    :style="{ width: size + 'px', height: size + 'px' }"
  >
    <svg viewBox="0 0 96 96" :width="size" :height="size">
      <defs>
        <filter :id="id" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" result="ink" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="ink"
            scale="1.5"
            xChannelSelector="R"
            yChannelSelector="G"
            result="rough"
          />
          <feComposite in="ink" in2="rough" operator="in" result="grain" />
          <feComponentTransfer in="grain" result="dust">
            <feFuncA type="linear" slope=".08" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode in="rough" />
            <feMergeNode in="dust" />
          </feMerge>
        </filter>
      </defs>
      <g :filter="'url(#' + id + ')'">
        <rect
          x="2"
          y="2"
          width="92"
          height="92"
          rx="3"
          :fill="stamp ? 'none' : 'currentColor'"
          stroke="currentColor"
          stroke-width="2"
        />
        <g
          text-anchor="middle"
          font-family="var(--font-serif)"
          font-weight="600"
          :fill="stamp ? 'currentColor' : 'var(--paper-raised)'"
          :font-size="chars.length === 3 ? 27 : 39"
        >
          <text
            v-for="(char, i) in chars"
            :key="i"
            :x="chars.length === 4 ? (i < 2 ? 68 : 28) : 48"
            :y="chars.length === 1 ? 61 : chars.length === 3 ? 28 + i * 27 : 41 + (i % 2) * 40"
          >
            {{ char }}
          </text>
        </g>
      </g>
    </svg>
    <template v-if="play"><i v-for="n in 4" :key="n" :style="{ '--angle': 45 + n * 90 + 'deg' }" /></template>
  </span>
</template>
<style scoped>
.seal {
  display: inline-flex;
  color: var(--c-primary);
  position: relative;
  flex: none;
  vertical-align: middle;
}
.stamp {
  transform: rotate(-4deg);
  animation: show var(--dur-base);
}
.play {
  animation: land var(--dur-stamp) var(--ease-stamp);
}
i {
  position: absolute;
  left: 49%;
  top: 49%;
  height: 3px;
  width: 3px;
  background: currentColor;
  border-radius: 50%;
  animation: splash 120ms 230ms both;
}
@keyframes land {
  from {
    opacity: 0;
    transform: rotate(-8deg) scale(1.3);
  }
}
@keyframes show {
  from {
    opacity: 0;
  }
}
@keyframes splash {
  from {
    transform: rotate(var(--angle)) translateX(60px);
  }
  to {
    opacity: 0;
    transform: rotate(var(--angle)) translateX(80px);
  }
}
</style>
