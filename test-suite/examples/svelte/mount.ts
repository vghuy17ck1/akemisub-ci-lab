import { mount as mountComponent, unmount } from 'svelte';
import Player from './Player.svelte';

export function mount(container: HTMLElement, props: Record<string, unknown>): () => void {
  const component = mountComponent(Player, { target: container, props: props as never });
  return () => void unmount(component);
}
