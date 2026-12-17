import type { EngineFontSource } from '@akemisub/core';
import type { AkemiSubOverlay, OverlayEngineOptions } from '@akemisub/element';
import { useEffect, useRef } from 'react';

export interface PlayerProps {
  videoSrc: string;
  captions: string;
  fonts: EngineFontSource[];
  options: OverlayEngineOptions;
  onReady?: () => void;
}

export function Player({ videoSrc, captions, fonts, options, onReady }: PlayerProps) {
  const overlay = useRef<AkemiSubOverlay>(null);
  useEffect(() => {
    const element = overlay.current;
    if (!element || !onReady) return;
    element.addEventListener('akemisub-ready', onReady);
    return () => element.removeEventListener('akemisub-ready', onReady);
  }, [onReady]);
  return (
    <akemisub-overlay ref={overlay} src={captions} type="vtt" fonts={fonts} options={options}>
      <video src={videoSrc} muted playsInline />
    </akemisub-overlay>
  );
}
