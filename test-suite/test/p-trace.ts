// Lab only, for the Safari park probes p1 and p2. Collects timestamped steps and writes them to results/.
import { commands } from 'vitest/browser';

export class Trace {
  private readonly lines: { ms: number; text: string }[] = [];
  private readonly start = performance.now();

  constructor(private readonly file: string) {}

  step(text: string): void {
    this.lines.push({ ms: performance.now() - this.start, text });
  }

  // `epochMs` is performance.timeOrigin + performance.now() of another thread
  stepAt(epochMs: number, text: string): void {
    this.lines.push({ ms: epochMs - (performance.timeOrigin + this.start), text });
  }

  async save(): Promise<void> {
    const sorted = [...this.lines].sort((a, b) => a.ms - b.ms);
    const body = sorted.map((l) => `${String(Math.round(l.ms)).padStart(7)} ms  ${l.text}`).join('\n');
    await commands.writeFile(this.file, `${body}\n`);
  }
}
