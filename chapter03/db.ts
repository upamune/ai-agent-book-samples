import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(
  new URL("./library03.db", import.meta.url)
);

db.exec(`
  CREATE TABLE IF NOT EXISTS borrowed_books (
    book_id INTEGER PRIMARY KEY
  )
`);

export const borrowedBooks = {
  has(bookId: number): boolean {
    return (
      db.prepare("SELECT 1 FROM borrowed_books WHERE book_id = ?").get(bookId) !==
      undefined
    );
  },
  add(bookId: number): void {
    db.prepare("INSERT OR IGNORE INTO borrowed_books (book_id) VALUES (?)").run(
      bookId
    );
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
