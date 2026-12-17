<script lang="ts">
import type { EngineFontSource } from '@akemisub/core';
import type { OverlayEngineOptions } from '@akemisub/element';

let {
  videoSrc,
  captions,
  fonts,
  options,
  onready,
}: {
  videoSrc: string;
  captions: string;
  fonts: EngineFontSource[];
  options: OverlayEngineOptions;
  onready?: () => void;
} = $props();
let overlay: HTMLElement;

$effect(() => {
  if (!onready) return;
  overlay.addEventListener('akemisub-ready', onready);
  return () => overlay.removeEventListener('akemisub-ready', onready);
});
</script>

<!-- Svelte sets a prop as a property when the element has one, else as an attribute -->
<akemisub-overlay bind:this={overlay} src={captions} type="vtt" {fonts} {options}>
  <video src={videoSrc} muted playsinline></video>
</akemisub-overlay>
