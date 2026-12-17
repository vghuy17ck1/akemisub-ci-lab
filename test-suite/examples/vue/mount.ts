import { createApp } from 'vue';
import Player from './Player.vue';

export function mount(container: HTMLElement, props: Record<string, unknown>): () => void {
  const app = createApp(Player, props);
  // Vue must know the tag is a custom element, or it looks for a component
  app.config.compilerOptions.isCustomElement = (tag) => tag === 'akemisub-overlay';
  app.mount(container);
  return () => app.unmount();
}
