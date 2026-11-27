// The iPhone's screen stream, decoded in the page: HEVC over /mirror/stream.bin into VideoFrames.
// Ported from mirror.js so the widget can paint frames onto the 3D phone instead of a 2D canvas.

const MIRROR = "/mirror";

export class MirrorStream {
  /**
   * onFrame(frame, src) is called (in an animation frame) with the newest VideoFrame and the
   * source rectangle that holds the picture ({w, h} from the top-left corner). Draw it right
   * away: the frame is closed after the call.
   * onState(state) reports "connecting" | "waiting" | "live" | "failed".
   */
  constructor({ onFrame, onState }) {
    this.onFrame = onFrame;
    this.onState = onState;
    this.generation = 0;
    this.abort = null;
    this.display = null; // the iPhone's real screen size: frames can be padded past it
    this.collapse = null; // picture shrunk into the top-left corner under fast motion
    this.lastCollapseCheck = 0;
    this.det = document.createElement("canvas");
    this.detCtx = this.det.getContext("2d", { willReadFrequently: true });
    this.pending = null;
    this.raf = 0;
    this.frames = 0;
  }

  start() {
    this.stop();
    const generation = ++this.generation;
    this.frames = 0;
    this.run(generation).catch(() => {
      if (generation === this.generation) this.onState("failed");
    });
  }

  stop() {
    this.generation++;
    if (this.abort) {
      this.abort();
      this.abort = null;
    }
    if (this.pending) {
      try {
        this.pending.close();
      } catch (_) {}
      this.pending = null;
    }
  }

  // The part of a frame that is the iPhone's screen.
  source(f) {
    let fw = f.displayWidth;
    let fh = f.displayHeight;
    if (this.display) {
      let dw = this.display.width;
      let dh = this.display.height;
      if (fw > fh !== dw > dh) [dw, dh] = [dh, dw];
      const scale = Math.min(1, fw / dw);
      fw = Math.min(fw, Math.round(dw * scale));
      fh = Math.min(fh, Math.round(dh * scale));
    }
    if (this.collapse) return { w: this.collapse.w, h: this.collapse.h, landscape: fw > fh };
    return { w: fw, h: fh, landscape: fw > fh };
  }

  // Under fast motion the encoder composites a shrunk picture top-left over gray padding.
  detectCollapse(f) {
    const now = performance.now();
    if (now - this.lastCollapseCheck < 200) return;
    this.lastCollapseCheck = now;
    const fw = f.displayWidth;
    const fh = f.displayHeight;
    const H = 256;
    const W = Math.max(8, Math.round((H * fw) / fh));
    this.det.width = W;
    this.det.height = H;
    try {
      this.detCtx.drawImage(f, 0, 0, W, H);
      const d = this.detCtx.getImageData(0, 0, W, H).data;
      const gray = (x, y) => {
        const i = (y * W + x) * 4;
        return Math.abs(d[i] - 128) < 6 && Math.abs(d[i + 1] - 128) < 6 && Math.abs(d[i + 2] - 128) < 6;
      };
      let cr = 0;
      for (let x = 0; x < W; x++) {
        let g = 0;
        let n = 0;
        for (let y = 0; y < H; y += 4) {
          n++;
          if (gray(x, y)) g++;
        }
        if (g / n < 0.6) cr = x;
      }
      let cb = 0;
      for (let y = 0; y < H; y++) {
        let g = 0;
        let n = 0;
        for (let x = 0; x < W; x += 4) {
          n++;
          if (gray(x, y)) g++;
        }
        if (g / n < 0.6) cb = y;
      }
      const cw = Math.round((cr / W) * fw);
      const ch = Math.round((cb / H) * fh);
      this.collapse = cw > fw * 0.2 && cw < fw * 0.92 && ch > fh * 0.2 && ch < fh * 0.92 ? { w: cw, h: ch } : null;
    } catch (_) {}
  }

  show(frame) {
    if (this.pending) {
      try {
        this.pending.close();
      } catch (_) {}
    }
    this.pending = frame;
    if (!this.raf) {
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        const f = this.pending;
        this.pending = null;
        if (!f) return;
        this.detectCollapse(f);
        try {
          this.onFrame(f, this.source(f));
        } finally {
          f.close();
        }
      });
    }
  }

  async codec(generation) {
    const delays = [200, 500, 1000, 2000, 3000, 4000];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (generation !== this.generation) return null;
      if (attempt > 0) await new Promise((r) => setTimeout(r, delays[attempt - 1]));
      try {
        const resp = await fetch(`${MIRROR}/codec`, { cache: "no-store" });
        if (!resp.ok) continue;
        const info = await resp.json();
        if (!info.codec || !info.description) continue;
        const description = Uint8Array.from(atob(info.description), (c) => c.charCodeAt(0));
        const display = info.display && info.display.width > 0 && info.display.height > 0 ? info.display : null;
        return { codec: info.codec.trim(), description, display };
      } catch (_) {}
    }
    throw new Error("codec unreachable");
  }

  async run(generation) {
    this.onState("connecting");
    const info = await this.codec(generation);
    if (!info || generation !== this.generation) return;
    this.display = info.display;
    const config = { codec: info.codec, description: info.description, optimizeForLatency: true };
    const support = await VideoDecoder.isConfigSupported({ codec: info.codec, description: info.description });
    if (!support.supported) {
      this.onState("failed");
      return;
    }

    let needsResync = false;
    let restartAsked = false;
    const build = () =>
      new VideoDecoder({
        output: (frame) => {
          if (generation !== this.generation) {
            frame.close();
            return;
          }
          if (this.frames++ === 0) this.onState("live");
          this.show(frame);
        },
        error: () => {
          needsResync = true;
          const path = !restartAsked && this.frames < 5 ? "restart" : "pli";
          restartAsked = true;
          fetch(`${MIRROR}/${path}`, { method: "POST", cache: "no-store" }).catch(() => {});
        },
      });
    let decoder = build();
    decoder.configure(config);
    const fresh = () => {
      try {
        decoder.close();
      } catch (_) {}
      decoder = build();
      decoder.configure(config);
    };
    this.onState("waiting");

    let resp = null;
    const delays = [300, 600, 1200, 2000, 3000, 5000, 8000];
    for (let a = 0; a <= delays.length; a++) {
      if (generation !== this.generation) return;
      if (a > 0) {
        await new Promise((r) => setTimeout(r, delays[a - 1]));
        if (a === 2) await fetch(`${MIRROR}/pli`, { method: "POST", cache: "no-store" }).catch(() => {});
      }
      try {
        const r = await fetch(`${MIRROR}/stream.bin`, { cache: "no-store" });
        if (r.ok) {
          resp = r;
          break;
        }
      } catch (_) {}
    }
    if (!resp || generation !== this.generation) {
      if (generation === this.generation) this.onState("failed");
      return;
    }

    const reader = resp.body.getReader();
    this.abort = () => reader.cancel().catch(() => {});
    let buf = new Uint8Array(0);
    let timestamp = 0;
    let gotKey = false;
    while (generation === this.generation) {
      const { value, done } = await reader.read();
      if (done) break;
      const merged = new Uint8Array(buf.length + value.length);
      merged.set(buf);
      merged.set(value, buf.length);
      buf = merged;
      while (buf.length >= 4) {
        const len = (buf[0] << 24) | (buf[1] << 16) | (buf[2] << 8) | buf[3];
        if (buf.length < 4 + len) break;
        const type = buf[4];
        const data = buf.slice(5, 4 + len);
        buf = buf.subarray(4 + len);
        if (type === 3) {
          // new decoder config (the display changed): pick up its size
          try {
            const cfg = JSON.parse(new TextDecoder().decode(data));
            if (cfg.display && cfg.display.width > 0) this.display = cfg.display;
          } catch (_) {}
          continue;
        }
        if (type === 4) continue; // rotation notice
        if (type === 2) {
          fresh();
          needsResync = false;
          gotKey = true;
        } else if (type === 0) {
          gotKey = true;
          if (needsResync) {
            fresh();
            needsResync = false;
          }
        }
        if (!gotKey || needsResync) continue;
        if (decoder.state !== "configured") {
          fresh();
          needsResync = true;
          continue;
        }
        try {
          decoder.decode(new EncodedVideoChunk({ type: type === 0 || type === 2 ? "key" : "delta", timestamp, data }));
          timestamp += 16666;
        } catch (_) {
          needsResync = true;
        }
      }
    }
    if (generation === this.generation) this.onState("failed");
  }
}

// --- input to the iPhone -----------------------------------------------------------------------

async function postJson(path, payload) {
  try {
    await fetch(`${MIRROR}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (_) {}
}

export const iphone = {
  button(name) {
    return postJson("/button", { name, state: "press" });
  },
  key(payload) {
    return postJson("/key", payload);
  },
};

// Touches go out strictly in order; queued moves collapse into the newest one.
const queue = [];
let busy = false;
export function sendTouch(type, x, y, isMove = false) {
  const last = queue[queue.length - 1];
  const ev = { type, x: Math.round(x), y: Math.round(y), isMove };
  if (isMove && last && last.isMove) queue[queue.length - 1] = ev;
  else queue.push(ev);
  pump();
}
async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { type, x, y } = queue.shift();
    await postJson("/touch", { type, x, y });
  }
  busy = false;
}
