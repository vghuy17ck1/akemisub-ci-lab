// The component files, as the tests import them
declare module '*.vue' {
  import type { DefineComponent } from 'vue';

  const component: DefineComponent<Record<string, unknown>>;
  export default component;
}

declare module '*.svelte' {
  import type { Component } from 'svelte';

  const component: Component<Record<string, never>>;
  export default component;
}

declare module '*.html?raw' {
  const source: string;
  export default source;
}
