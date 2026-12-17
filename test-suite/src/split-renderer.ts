// Renders a frame with its events split over several renderers in one thread, as helper workers will.
import {
  ClaimBlock,
  Claimer,
  CpuRenderer,
  type CpuRendererOptions,
  type DrawnEvent,
  EventHelper,
  EventSender,
  EventShares,
  FontFeed,
  type FontManager,
  FontMirror,
  type FramePlan,
  RemoteMasks,
  SharedEventArena,
  type SharedEventPart,
  SharedFaceFiles,
  trackHeader,
} from '@akemisub/core';

export interface SplitOptions {
  readonly helpers: number;
  /** Moves every event to the next renderer on each frame, to mix what the caches have seen. */
  readonly rotate?: boolean;
  readonly layout?: Partial<CpuRendererOptions>;
  /** Byte limit of the store of helper masks. */
  readonly storeBytes?: number;
  /**
   * Helpers are `EventHelper`s that read their events from a shared arena and claim the frame's
   * units from a block, as on an isolated page. The layout renderer claims a random number of
   * them, from the seed, and the helpers draw their claims one after the other at each await, so
   * units go to renderers in many orders. The limits are small to empty the arena often.
   */
  readonly shared?: { readonly seed: number; readonly capacity?: number; readonly bytes?: number };
}

interface Helper {
  readonly renderer: CpuRenderer;
  readonly fonts: FontMirror;
  readonly feed: FontFeed;
  readonly sender: EventSender;
  // the helper of the shared path, which has its renderer inside
  readonly worker: EventHelper | null;
  loaded: boolean;
  arenaId: number;
  claimId: number;
}

export class SplitRenderer {
  /** Events that helpers drew since creation, and those they handed back. */
  remoteEvents = 0;
  handedBack = 0;
  /** Masks the store dropped and told a helper about. */
  droppedMasks = 0;
  readonly layout: CpuRenderer;
  readonly store: RemoteMasks;
  private readonly helpers: Helper[];
  private readonly rotate: boolean;
  private readonly arena: SharedEventArena | null;
  private readonly sharedOptions: CpuRendererOptions;
  private readonly active: Int32Array;
  private readonly drawn = new Map<number, DrawnEvent>();
  private random = 0;
  private block: ClaimBlock | null = null;
  private shares: EventShares | null = null;
  // 1, so helpers get events on the first frame, before anything can be replayed
  private frame = 1;

  constructor(options: CpuRendererOptions & { fonts: FontManager }, split: SplitOptions) {
    this.layout = new CpuRenderer({ ...options, ...split.layout });
    // helpers do not report the parse warnings a second time
    const { onWarning: _, ...shared } = options;
    this.sharedOptions = options;
    const capacity = split.shared?.capacity ?? 16_384;
    this.arena = split.shared ? new SharedEventArena(capacity, split.shared.bytes) : null;
    const faces = new SharedFaceFiles();
    this.helpers = Array.from({ length: split.helpers }, () => {
      const fonts = new FontMirror();
      return {
        // the shared path has the renderer in its helper
        renderer: split.shared ? this.layout : new CpuRenderer({ ...shared, fonts }),
        fonts,
        feed: split.shared
          ? new FontFeed(options.fonts.store, faces)
          : new FontFeed(options.fonts.store),
        sender: new EventSender(),
        worker: split.shared ? new EventHelper(() => null) : null,
        loaded: false,
        arenaId: 0,
        claimId: 0,
      };
    });
    this.random = split.shared?.seed ?? 0;
    this.rotate = split.rotate === true;
    this.store = new RemoteMasks(split.storeBytes);
    this.active = new Int32Array(this.layout.track.events.count);
    this.layout.eventSource = {
      claims: (ev) => this.drawn.has(ev),
      take: (ev) => this.drawn.get(ev) ?? null,
    };
  }

  /** Units drawn by the layout renderer and by helpers in claimed frames, and units stolen. */
  private sharedFrames = 0;
  claimedHere = 0;
  claimedAway = 0;

  // mulberry32
  private next(): number {
    this.random = (this.random + 0x6d2b79f5) | 0;
    let t = Math.imul(this.random ^ (this.random >>> 15), 1 | this.random);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  async render(timeMs: number): Promise<FramePlan> {
    if (this.arena) return this.renderClaimed(timeMs);
    const count = this.layout.eventsToDraw(timeMs, this.active);
    const parts = this.helpers.length + 1;
    const lists: number[][] = this.helpers.map(() => []);
    for (let j = 0; j < count; j++) {
      const ev = this.active[j] as number;
      const part = (ev + (this.rotate ? this.frame : 0)) % parts;
      // part 0 is the layout renderer's own share
      if (part > 0) lists[part - 1]?.push(ev);
    }
    this.frame++;
    this.drawn.clear();
    for (let k = 0; k < this.helpers.length; k++) {
      const { renderer, fonts, feed, sender } = this.helpers[k] as Helper;
      const update = feed.next(this.layout.fontEpoch, this.layout.usedFontSets);
      if (await fonts.apply(structuredClone(update))) renderer.fontsChanged();
      const list = lists[k] as number[];
      const dropped = this.store.takeDropped(k);
      this.droppedMasks += dropped.length;
      sender.forget(dropped);
      const batch = sender.pack(await renderer.renderEvents(timeMs, list), list.length);
      // as a message with transfers would
      const { ids, masks, bytes, images } = batch;
      const transfer = [batch.events, images, ids, bytes, ...masks].map(
        (a) => a.buffer as ArrayBuffer,
      );
      const events = this.store.receive(k, structuredClone(batch, { transfer }));
      for (let i = 0; i < list.length; i++) {
        const event = events[i] as DrawnEvent;
        if (event.needsMain) this.handedBack++;
        else this.drawn.set(list[i] as number, event);
      }
    }
    this.remoteEvents += this.drawn.size;
    const plan = await this.layout.render(timeMs);
    this.store.endFrame();
    return plan;
  }

  // The frame is shared by claims: every event is in the arena once, the units are in a block,
  // and the layout renderer and the helpers claim them.
  private async renderClaimed(timeMs: number): Promise<FramePlan> {
    const arena = this.arena as SharedEventArena;
    const count = this.layout.eventsToDraw(timeMs, this.active);
    const list = Int32Array.from(this.active.subarray(0, count));
    const parties = this.helpers.length + 1;
    this.frame++;
    this.drawn.clear();
    if (count === 0) return this.layout.render(timeMs);
    const part: SharedEventPart = {
      events: list,
      count,
      slots: new Int32Array(0),
      languages: new Uint8Array(0),
    };
    arena.place(this.layout, [part]);
    const block = this.block ?? new ClaimBlock(arena.capacity);
    const shares = this.shares ?? new EventShares(this.layout.track, 540);
    this.block = block;
    this.shares = shares;
    // every frame shares what it can, as texts or as single events
    const split = this.next() < 0.5 ? 0 : 1000;
    shares.assign(list, count, parties, 0, 0, split);
    block.begin(this.frame, parties);
    for (let i = 0; i < count; i++) {
      block.setEvent(i, part.slots[i] as number, part.languages[i] as number);
    }
    shares.buildUnits(list, count, block);
    const unitOf = new Map<number, number>();
    for (let i = 0; i < count; i++) unitOf.set(list[i] as number, i);
    const seen = new Uint8Array(count);
    const claimer = new Claimer(block);
    claimer.begin(0, this.frame);
    // the layout renderer takes some units, none of them (every other frame), or all of them
    const choice = this.next();
    let allowed =
      choice < 0.25 || this.sharedFrames++ % 2 === 0
        ? 0
        : choice < 0.5
          ? block.unitCount
          : Math.floor(this.next() * (block.unitCount + 1));
    if (this.next() < 0.5) claimer.stealFirst = true;
    const own: number[] = [];
    let at = 0;
    this.layout.eventSource = {
      claims: () => false,
      take: (ev) => this.drawn.get(ev) ?? null,
      begin: () => {
        at = 0;
      },
      inUnit: (ev) => unitOf.has(ev),
      nextOwn: (out) => {
        let u: number;
        if (at < own.length) u = own[at++] as number;
        else {
          if (allowed === 0) return -1;
          u = claimer.next();
          if (u < 0) return -1;
          allowed--;
          own.push(u);
          at = own.length;
        }
        const n = block.eventsOf(u);
        for (let k = 0; k < n; k++) out[k] = list[block.positionOf(u, k)] as number;
        return n;
      },
    };
    const helped = this.drawClaims(timeMs, block, list, count, seen);
    let plan: FramePlan;
    try {
      plan = await this.layout.renderShared(timeMs, () => helped);
    } finally {
      this.layout.eventSource = null;
    }
    // every unit has an owner, and every event of a unit was drawn once, by one renderer
    for (const u of own)
      for (let k = 0; k < block.eventsOf(u); k++) {
        const p = block.positionOf(u, k);
        seen[p] = (seen[p] ?? 0) + 1;
      }
    for (let u = 0; u < block.unitCount; u++) {
      if (block.claimedBy(u) < 0) throw new Error(`unit ${u} was not claimed`);
    }
    for (let i = 0; i < count; i++) {
      if (seen[i] !== 1) {
        const by = Array.from(
          { length: block.unitCount },
          (_, u) => `${u}:${block.claimedBy(u)}x${block.eventsOf(u)}`,
        );
        throw new Error(
          `event ${list[i]} drawn ${seen[i]} times, count ${count} units ${by.join(' ')} own ${own} allowed ${allowed}`,
        );
      }
    }
    this.claimedHere += own.length;
    this.claimedAway += block.unitCount - own.length;
    this.drawn.clear();
    this.store.endFrame();
    return plan;
  }

  private async drawClaims(
    timeMs: number,
    block: ClaimBlock,
    list: Int32Array,
    count: number,
    seen: Uint8Array,
  ): Promise<void> {
    const arena = this.arena as SharedEventArena;
    await Promise.all(
      this.helpers.map(async (helper, k) => {
        const worker = helper.worker as EventHelper;
        if (!helper.loaded) {
          helper.loaded = true;
          const header = trackHeader(this.layout.track, arena.capacity);
          await worker.handle(
            structuredClone({
              type: 'track',
              id: 0,
              header,
              tileOrder: this.sharedOptions.tileOrder ?? 4,
              config: this.layout.config(this.helpers.length + 1),
              arena: arena.buffers,
            }),
          );
          helper.arenaId = arena.buffers.id;
        }
        const dropped = this.store.takeDropped(k);
        this.droppedMasks += dropped.length;
        const first = helper.claimId !== block.id;
        helper.claimId = block.id;
        const message = {
          type: 'draw-shared',
          id: 0,
          timeMs,
          generation: arena.generation,
          arena: helper.arenaId === arena.buffers.id ? undefined : arena.buffers,
          claims: { frame: this.frame, party: k + 1, block: first ? block.buffers : undefined },
          fonts: helper.feed.next(this.layout.fontEpoch, this.layout.usedFontSets),
          config: undefined,
          dropped,
        } as const;
        helper.arenaId = arena.buffers.id;
        const [sent, back] = await worker.handle(
          structuredClone(message, { transfer: [dropped.buffer as ArrayBuffer] }),
        );
        // as a message with transfers would
        const reply = structuredClone(sent, { transfer: back });
        if (reply.type !== 'drawn' || !reply.positions) throw new Error('the helper did not draw');
        const events = this.store.receive(k, reply.batch);
        for (let i = 0; i < reply.positions.length; i++) {
          const position = reply.positions[i] as number;
          if (position >= count) throw new Error('a helper drew an event outside the frame');
          seen[position] = (seen[position] ?? 0) + 1;
          const event = events[i] as DrawnEvent;
          if (event.needsMain) this.handedBack++;
          else {
            event.eventIndex = list[position] as number;
            this.drawn.set(list[position] as number, event);
            this.remoteEvents++;
          }
        }
      }),
    );
  }

  /** The arena of the shared path, to see it empty. */
  get sharedArena(): SharedEventArena | null {
    return this.arena;
  }

  /** What the app does after fonts changed. */
  fontsChanged(): void {
    this.layout.fontsChanged();
  }
}
