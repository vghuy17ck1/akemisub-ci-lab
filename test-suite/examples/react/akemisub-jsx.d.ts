// Types for <akemisub-overlay> in JSX. React 19 sets the props that the element has a property
// for (`fonts`, `options`, `src`) as properties, and the rest as attributes.
import type { AkemiSubOverlay } from '@akemisub/element';

type OverlayProps = Partial<
  Pick<
    AkemiSubOverlay,
    'src' | 'type' | 'language' | 'backend' | 'timeOffset' | 'fonts' | 'options' | 'userStyle'
  >
> & { for?: string };

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'akemisub-overlay': React.DetailedHTMLProps<
        React.HTMLAttributes<AkemiSubOverlay>,
        AkemiSubOverlay
      > &
        OverlayProps;
    }
  }
}
