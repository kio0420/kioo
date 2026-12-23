// Read-only view of the player's game folder. Paths are relative to the game root with '/'
// separators; lookups ignore case because the game runs on Windows' case-insensitive file system.

export interface FileSource {
  /** All files under the given folders (relative paths, original case). */
  list(dirs: string[]): Promise<string[]>;
  read(path: string): Promise<Uint8Array>;
  size(path: string): Promise<number>;
}

/** Only these parts of the install are read (gfx/, sound/ etc. are huge and not needed). */
export const NEEDED_DIRS = [
  'map', 'history/states', 'history/countries', 'common/country_tags', 'common/countries',
  'common/state_category', 'common/buildings', 'common/ideologies',
  'localisation/english', 'localisation/simp_chinese', 'events', 'interface',
];
export const ROOT_FILES = ['launcher-settings.json'];

const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

/** Directory handle from the File System Access API (Chrome/Edge). */
export function handleSource(root: FileSystemDirectoryHandle): FileSource {
  const files = new Map<string, FileSystemFileHandle>();
  const real = new Map<string, string>();
  let listed: Promise<void> | null = null;
  async function walk(dir: FileSystemDirectoryHandle, prefix: string, depth: number): Promise<void> {
    // @ts-expect-error: values() is not in older DOM typings
    for await (const entry of dir.values() as AsyncIterable<FileSystemHandle>) {
      const path = prefix + entry.name;
      if (entry.kind === 'file') { files.set(norm(path), entry as FileSystemFileHandle); real.set(norm(path), path); }
      else if (depth < 6) await walk(entry as FileSystemDirectoryHandle, path + '/', depth + 1);
    }
  }
  async function sub(path: string): Promise<FileSystemDirectoryHandle | null> {
    let d = root;
    for (const part of path.split('/')) {
      let next: FileSystemDirectoryHandle | null = null;
      // @ts-expect-error: values() is not in older DOM typings
      for await (const e of d.values() as AsyncIterable<FileSystemHandle>) if (e.kind === 'directory' && e.name.toLowerCase() === part) { next = e as FileSystemDirectoryHandle; break; }
      if (!next) return null;
      d = next;
    }
    return d;
  }
  async function ensure(dirs: string[]) {
    for (const dir of dirs) {
      const d = await sub(dir);
      if (d) await walk(d, dir + '/', dir === 'map' ? 1 : 0);
    }
    // @ts-expect-error: values() is not in older DOM typings
    for await (const e of root.values() as AsyncIterable<FileSystemHandle>) if (e.kind === 'file') { files.set(norm(e.name), e as FileSystemFileHandle); real.set(norm(e.name), e.name); }
  }
  return {
    async list(dirs) {
      listed ??= ensure(NEEDED_DIRS);
      await listed;
      const pre = dirs.map((d) => norm(d) + '/');
      return [...real.entries()].filter(([k]) => pre.some((p) => k.startsWith(p)) || dirs.length === 0).map(([, v]) => v);
    },
    async read(path) {
      listed ??= ensure(NEEDED_DIRS);
      await listed;
      const h = files.get(norm(path));
      if (!h) throw new Error(`找不到 ${path}`);
      return new Uint8Array(await (await h.getFile()).arrayBuffer());
    },
    async size(path) {
      const h = files.get(norm(path));
      return h ? (await h.getFile()).size : -1;
    },
  };
}

/** Files from <input webkitdirectory> (Firefox/Safari) or a dropped folder. */
export function fileListSource(entries: { path: string; file: Blob }[]): FileSource {
  // webkitRelativePath starts with the chosen folder's own name; drop it when the game's
  // folders sit one level below.
  const paths = entries.map((e) => e.path.replace(/\\/g, '/'));
  const strip = paths.length && !paths.some((p) => norm(p).startsWith('map/')) && paths.every((p) => p.includes('/'));
  const m = new Map<string, { real: string; file: Blob }>();
  entries.forEach((e, i) => {
    const real = strip ? paths[i]!.slice(paths[i]!.indexOf('/') + 1) : paths[i]!;
    m.set(norm(real), { real, file: e.file });
  });
  return {
    async list(dirs) {
      const pre = dirs.map((d) => norm(d) + '/');
      return [...m.entries()].filter(([k]) => dirs.length === 0 || pre.some((p) => k.startsWith(p))).map(([, v]) => v.real);
    },
    async read(path) {
      const e = m.get(norm(path));
      if (!e) throw new Error(`找不到 ${path}`);
      return new Uint8Array(await e.file.arrayBuffer());
    },
    async size(path) { return m.get(norm(path))?.file.size ?? -1; },
  };
}

/** Files served over HTTP (the built-in demo data). `files` maps relative path → URL. */
export function urlSource(files: Record<string, string>): FileSource {
  const m = new Map(Object.entries(files).map(([k, v]) => [norm(k), { real: k, url: v }]));
  const cache = new Map<string, Uint8Array>();
  return {
    async list(dirs) {
      const pre = dirs.map((d) => norm(d) + '/');
      return [...m.entries()].filter(([k]) => dirs.length === 0 || pre.some((p) => k.startsWith(p))).map(([, v]) => v.real);
    },
    async read(path) {
      const k = norm(path);
      const e = m.get(k);
      if (!e) throw new Error(`找不到 ${path}`);
      if (!cache.has(k) && e.url.startsWith('data:')) {
        // Vite inlines small assets as data: URLs; the page's CSP does not allow fetching those
        const comma = e.url.indexOf(',');
        const meta = e.url.slice(5, comma), body = e.url.slice(comma + 1);
        cache.set(k, meta.endsWith(';base64') ? Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body)));
      }
      if (!cache.has(k)) {
        const r = await fetch(e.url);
        if (!r.ok) throw new Error(`讀不到 ${path}（HTTP ${r.status}）`);
        cache.set(k, new Uint8Array(await r.arrayBuffer()));
      }
      return cache.get(k)!;
    },
    async size(path) { return m.has(norm(path)) ? (await this.read(path)).length : -1; },
  };
}

/** Map of path → bytes (tests). */
export function memorySource(files: Map<string, Uint8Array>): FileSource {
  const m = new Map([...files].map(([k, v]) => [norm(k), { real: k, data: v }]));
  return {
    async list(dirs) {
      const pre = dirs.map((d) => norm(d) + '/');
      return [...m.entries()].filter(([k]) => dirs.length === 0 || pre.some((p) => k.startsWith(p))).map(([, v]) => v.real);
    },
    async read(path) {
      const e = m.get(norm(path));
      if (!e) throw new Error(`找不到 ${path}`);
      return e.data;
    },
    async size(path) { return m.get(norm(path))?.data.length ?? -1; },
  };
}
