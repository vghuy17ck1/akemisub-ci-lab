import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Player, type PlayerProps } from './Player.tsx';

export function mount(container: HTMLElement, props: PlayerProps): () => void {
  const root = createRoot(container);
  flushSync(() => root.render(<Player {...props} />));
  return () => flushSync(() => root.unmount());
}
