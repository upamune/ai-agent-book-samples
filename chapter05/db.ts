import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(new URL("./library05.db", import.meta.url));

db.exec(`
  CREATE TABLE IF NOT EXISTS borrowed_books (
    book_id INTEGER PRIMARY KEY
  );
  CREATE TABLE IF NOT EXISTS borrow_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL,
    borrowed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    returned_at TEXT
  );
`);

export const borrowedBooks = {
  has(bookId: number): boolean {
    return (
      db.prepare("SELECT 1 FROM borrowed_books WHERE book_id = ?").get(bookId) !== undefined
    );
  },
  add(bookId: number): void {
    db.prepare("INSERT OR IGNORE INTO borrowed_books (book_id) VALUES (?)").run(bookId);
  },
  delete(bookId: number): void {
    db.prepare("DELETE FROM borrowed_books WHERE book_id = ?").run(bookId);
  },
  get size(): number {
    const row = db
      .prepare("SELECT COUNT(*) as count FROM borrowed_books")
      .get() as { count: number };
    return row.count;
  },
  ids(): number[] {
    const rows = db.prepare("SELECT book_id FROM borrowed_books").all() as {
      book_id: number;
    }[];
    return rows.map((r) => r.book_id);
  },
};

export type HistoryEntry = {
  id: number;
  book_id: number;
  borrowed_at: string;
  returned_at: string;
};

export const borrowHistory = {
  record(bookId: number): void {
    db.prepare(
      "INSERT INTO borrow_history (book_id, borrowed_at) VALUES (?, datetime('now', 'localtime'))"
    ).run(bookId);
  },
  complete(bookId: number): void {
    db.prepare(
      "UPDATE borrow_history SET returned_at = datetime('now', 'localtime') WHERE book_id = ? AND returned_at IS NULL"
    ).run(bookId);
  },
  ids(): number[] {
    const rows = db.prepare("SELECT DISTINCT book_id FROM borrow_history").all() as {
      book_id: number;
    }[];
    return rows.map((r) => r.book_id);
  },
  list(): HistoryEntry[] {
    return db
      .prepare(
        "SELECT * FROM borrow_history WHERE returned_at IS NOT NULL ORDER BY returned_at DESC"
      )
      .all() as HistoryEntry[];
  },
};
