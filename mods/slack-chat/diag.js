// Always-on, low-volume record of how a chat binds to its session log, for "the chat stopped
// following the agent" reports. Only rare events go here (visibility flips, locate results, log
// (re)starts, check() failures), so it stays cheap. Last MAX lines per terminal, under data/slack-chat.
import { appHome } from "herdr";
import * as fs from "fs/promises";

const MAX = 300;

export class BindDiag {
  constructor(getId) {
    this.getId = getId;
    this.lines = null;   // loaded lazily from the file, then kept in memory
    this.writing = null;
    this.dirty = false;
    this.last = new Map(); // event -> signature, to skip repeats
  }

  path() {
    const id = String(this.getId() || "chat").replace(/[^A-Za-z0-9._-]+/g, "_");
    return `${appHome()}/data/slack-chat/diag-${id}.log`;
  }

  // `sig` (optional) dedupes an event that would otherwise repeat every tick.
  record(event, data = {}, sig = null) {
    if (sig != null) {
      if (this.last.get(event) === sig) return;
      this.last.set(event, sig);
    }
    let line;
    try { line = `${new Date().toISOString()} ${event} ${JSON.stringify(data)}`; }
    catch { line = `${new Date().toISOString()} ${event} (unserializable)`; }
    this.queue = [...(this.queue ?? []), line];
    this.flush();
  }

  flush() {
    if (this.writing) { this.dirty = true; return; }
    this.writing = (async () => {
      do {
        this.dirty = false;
        const path = this.path();
        if (this.lines == null || this.linesPath !== path) {
          const old = await fs.readFile(path, "utf8").catch(() => "");
          this.lines = old.split("\n").filter(Boolean);
          this.linesPath = path;
        }
        const add = this.queue ?? [];
        this.queue = [];
        this.lines = [...this.lines, ...add].slice(-MAX);
        await fs.mkdir(`${appHome()}/data/slack-chat`, { recursive: true }).catch(() => {});
        await fs.writeFile(path, this.lines.join("\n") + "\n").catch(() => {});
      } while (this.dirty || this.queue?.length);
    })().finally(() => { this.writing = null; });
  }
}
