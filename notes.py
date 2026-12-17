"""Full-text index of the myMD vault on the server, for the assistant.

Two kinds of search, merged with reciprocal-rank fusion:
- keyword: SQLite FTS5 trigram (substring match, works for Chinese) plus LIKE for 1–2 character terms;
- meaning: embeddings of ~700-char chunks (only when an embedding-capable gateway is configured).

Notes arrive from the Mac via notes_sync.py (POST /api/notes/sync); unchanged files are skipped by sha.
"""
import json
import re
import threading
import time
from array import array
from operator import mul

from store import now_iso

SCHEMA = """
CREATE TABLE IF NOT EXISTS notes (
    path TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    folder TEXT NOT NULL DEFAULT '',
    mtime TEXT NOT NULL DEFAULT '',
    sha TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(path UNINDEXED, title, body, tokenize='trigram');
CREATE TABLE IF NOT EXISTS note_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL,
    idx INTEGER NOT NULL,
    text TEXT NOT NULL,
    vec BLOB
);
CREATE INDEX IF NOT EXISTS note_chunks_path ON note_chunks(path);
"""

CHUNK = 700


def chunks(title, content):
    """Split a note by headings/paragraphs into ~CHUNK-char pieces, each prefixed with its heading path."""
    out, heads, buf = [], [], ""

    def flush():
        nonlocal buf
        t = buf.strip()
        if t:
            out.append(f"《{title}》{' > '.join(h for h in heads if h)}\n{t}")
        buf = ""

    for line in content.splitlines():
        m = re.match(r"^(#{1,4})\s+(.*)", line)
        if m:
            flush()
            lvl = len(m.group(1))
            keep = heads[:lvl - 1]
            heads[:] = keep + [""] * (lvl - 1 - len(keep)) + [m.group(2).strip()[:40]]
            continue
        if len(buf) + len(line) > CHUNK and buf:
            flush()
        while len(line) > CHUNK:
            buf += line[:CHUNK]
            flush()
            line = line[CHUNK:]
        buf += line + "\n"
    flush()
    return out or [f"《{title}》"]


def terms_of(query):
    parts = re.split(r"[\s,，。；;、/|()（）\"'“”?？!！:：]+", query or "")
    return [p for p in dict.fromkeys(x.strip() for x in parts) if p]


class Notes:
    def __init__(self, store, ai):
        self.store, self.ai = store, ai
        self.lock = threading.Lock()
        self._vecs = None
        self._embedding = False
        self.last_error = ""
        with store.conn() as c:
            c.executescript(SCHEMA)

    # ---------- sync ----------
    def state(self):
        with self.store.conn() as c:
            return {r[0]: r[1] for r in c.execute("SELECT path, sha FROM notes")}

    def sync(self, files, keep=None):
        changed = 0
        with self.store.conn() as c:
            for f in files or []:
                path = str(f.get("path", "")).strip()
                content = str(f.get("content", ""))[:400000]
                if not path or not f.get("sha"):
                    continue
                title = str(f.get("title") or path.rsplit("/", 1)[-1].removesuffix(".md"))[:200]
                c.execute("INSERT OR REPLACE INTO notes(path,title,folder,mtime,sha,content,updated_at) VALUES(?,?,?,?,?,?,?)",
                          (path, title, str(f.get("folder", ""))[:200], str(f.get("mtime", ""))[:20], f["sha"], content, now_iso()))
                c.execute("DELETE FROM notes_fts WHERE path=?", (path,))
                c.execute("INSERT INTO notes_fts(path,title,body) VALUES(?,?,?)", (path, title, content))
                c.execute("DELETE FROM note_chunks WHERE path=?", (path,))
                c.executemany("INSERT INTO note_chunks(path,idx,text) VALUES(?,?,?)",
                              [(path, i, t) for i, t in enumerate(chunks(title, content))])
                changed += 1
            removed = 0
            if keep is not None:
                keep = set(keep)
                gone = [p for (p,) in c.execute("SELECT path FROM notes") if p not in keep]
                for p in gone:
                    c.execute("DELETE FROM notes WHERE path=?", (p,))
                    c.execute("DELETE FROM notes_fts WHERE path=?", (p,))
                    c.execute("DELETE FROM note_chunks WHERE path=?", (p,))
                removed = len(gone)
        if changed or removed:
            self._vecs = None
        self.embed_async()
        return {"changed": changed, "removed": removed, **self.stats()}

    def stats(self):
        with self.store.conn() as c:
            n, size = c.execute("SELECT COUNT(*), COALESCE(SUM(length(content)),0) FROM notes").fetchone()
            ch, emb = c.execute("SELECT COUNT(*), COUNT(vec) FROM note_chunks").fetchone()
            last = c.execute("SELECT MAX(updated_at) FROM notes").fetchone()[0]
        return {"notes": n, "chars": size, "chunks": ch, "embedded": emb, "updated_at": last,
                "embedding": self._embedding, "error": self.last_error}

    # ---------- embeddings ----------
    def embed_async(self):
        if self._embedding or not self.ai.embed_enabled():
            return
        self._embedding = True
        threading.Thread(target=self._embed_pending, daemon=True).start()

    def _embed_pending(self):
        try:
            while True:
                with self.store.conn() as c:
                    rows = c.execute("SELECT id, text FROM note_chunks WHERE vec IS NULL LIMIT 64").fetchall()
                if not rows:
                    break
                try:
                    vecs = self.ai.embed([r[1] for r in rows])
                except Exception as exc:  # noqa: BLE001 — retry later, keep keyword search working
                    self.last_error = f"{time.strftime('%m-%d %H:%M')} {exc}"[:300]
                    break
                with self.store.conn() as c:
                    c.executemany("UPDATE note_chunks SET vec=? WHERE id=?",
                                  [(array("f", v).tobytes(), r[0]) for r, v in zip(rows, vecs)])
                self._vecs = None
                self.last_error = ""
        finally:
            self._embedding = False

    def _vectors(self):
        if self._vecs is None:
            with self.store.conn() as c:
                rows = c.execute("SELECT id, path, text, vec FROM note_chunks WHERE vec IS NOT NULL").fetchall()
            out = []
            for cid, path, text, blob in rows:
                v = array("f")
                v.frombytes(blob)
                out.append((cid, path, text, v))
            self._vecs = out
        return self._vecs

    # ---------- search ----------
    def _keyword(self, terms, folder=None):
        score, where = {}, {}
        with self.store.conn() as c:
            for t in terms[:8]:
                if len(t) >= 3:
                    q = '"' + t.replace('"', '""') + '"'
                    rows = c.execute("SELECT path, bm25(notes_fts, 5.0, 1.0) FROM notes_fts WHERE notes_fts MATCH ? "
                                     "ORDER BY 2 LIMIT 40", (q,)).fetchall()
                    hits = [(p, -b) for p, b in rows]
                else:
                    like = f"%{t}%"
                    rows = c.execute("SELECT path, title, content FROM notes WHERE title LIKE ? OR content LIKE ? LIMIT 200",
                                     (like, like)).fetchall()
                    hits = [(p, (5 if t in ti else 0) + min(co.count(t), 10) * 0.3) for p, ti, co in rows]
                for p, s in hits:
                    score[p] = score.get(p, 0) + 1 + s * 0.1
                    where.setdefault(p, t)
        ranked = sorted(score, key=lambda p: -score[p])
        if folder:
            ranked = [p for p in ranked if p.startswith(folder)]
        return ranked[:20], where

    def _semantic(self, query, folder=None):
        vecs = self._vectors()
        if not vecs or not self.ai.embed_enabled():
            return [], {}
        try:
            q = self.ai.embed([query])[0]
        except Exception:  # noqa: BLE001
            return [], {}
        scored = sorted(((sum(map(mul, q, v)), path, text) for _, path, text, v in vecs
                         if not folder or path.startswith(folder)), key=lambda x: -x[0])
        best, order = {}, []
        for s, path, text in scored[:60]:
            if path not in best:
                best[path] = text
                order.append(path)
        return order[:20], best

    def search(self, query, keywords=None, folder=None, k=8):
        terms = list(dict.fromkeys((keywords or []) + terms_of(query)))
        kw, kw_where = self._keyword(terms, folder)
        sem, sem_text = self._semantic(query, folder)
        fused = {}
        for lst in (kw, sem):
            for i, p in enumerate(lst):
                fused[p] = fused.get(p, 0) + 1 / (60 + i)
        paths = sorted(fused, key=lambda p: -fused[p])[:k]
        if not paths:
            return []
        with self.store.conn() as c:
            meta = {r[0]: r for r in c.execute(
                f"SELECT path, title, folder, mtime, content FROM notes WHERE path IN ({','.join('?' * len(paths))})", paths)}
        out = []
        for p in paths:
            if p not in meta:
                continue
            _, title, folder_, mtime, content = meta[p]
            if p in kw_where:
                i = content.find(kw_where[p])
                snip = content[max(0, i - 150): i + 350] if i >= 0 else content[:400]
            else:
                snip = sem_text.get(p, content[:400])
            out.append({"path": p, "title": title, "folder": folder_, "mtime": mtime,
                        "match": "关键词+语义" if (p in kw_where and p in sem_text) else ("关键词" if p in kw_where else "语义"),
                        "snippet": re.sub(r"\n{2,}", "\n", snip).strip()[:500], "chars": len(content)})
        return out

    def read(self, path, offset=0, limit=6000):
        with self.store.conn() as c:
            r = c.execute("SELECT title, folder, mtime, content FROM notes WHERE path=?", (path,)).fetchone()
            if not r:
                r2 = c.execute("SELECT path FROM notes WHERE path LIKE ? OR title=? LIMIT 1", (f"%{path}%", path)).fetchone()
                if r2:
                    path = r2[0]
                    r = c.execute("SELECT title, folder, mtime, content FROM notes WHERE path=?", (path,)).fetchone()
        if not r:
            return None
        title, folder, mtime, content = r
        offset = max(0, int(offset or 0))
        part = content[offset: offset + limit]
        return {"path": path, "title": title, "folder": folder, "mtime": mtime, "total_chars": len(content),
                "offset": offset, "content": part, "more": offset + limit < len(content)}

    def folders(self):
        with self.store.conn() as c:
            return [{"folder": r[0], "notes": r[1]} for r in c.execute(
                "SELECT folder, COUNT(*) FROM notes GROUP BY folder ORDER BY 2 DESC")]

    def recent(self, limit=15):
        with self.store.conn() as c:
            return [dict(zip(("path", "title", "mtime"), r)) for r in c.execute(
                "SELECT path, title, mtime FROM notes ORDER BY mtime DESC LIMIT ?", (limit,))]


def dumps(x):
    return json.dumps(x, ensure_ascii=False)
