<script setup lang="ts">
import type { EngineFontSource } from '@akemisub/core';
import type { OverlayEngineOptions } from '@akemisub/element';

defineProps<{
  videoSrc: string;
  captions: string;
  fonts: EngineFontSource[];
  options: OverlayEngineOptions;
}>();
const emit = defineEmits<{ ready: [] }>();
</script>

<template>
  <!-- `.prop` sets a property, as buffers and objects need -->
  <akemisub-overlay
    :src="captions"
    type="vtt"
    :fonts.prop="fonts"
    :options.prop="options"
    @akemisub-ready="emit('ready')"
  >
    <video :src="videoSrc" muted playsinline />
  </akemisub-overlay>
</template>
