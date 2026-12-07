import { useCallback, useEffect, useState } from "react";
import useAuth from "./useAuth.js";
import "./App.css";
import {
  createBook,
  deleteBook,
  getBooks,
  getStats,
  getTags,
  patchBook,
  updateBook,
} from "./api/books";
import {
  createAuthor,
  deleteAuthor,
  getAuthors,
  updateAuthor,
} from "./api/authors";

const blankBook = {
  title: "",
  author: "",
  year: "",
  genre: "other",
  read: false,
  rating: "",
  tags: "",
};
const genres = ["fiction", "non-fiction", "science", "history", "fantasy", "other"];
const pageSize = 6;

function errorState(error) {
  return { message: error.message, details: error.details || [] };
}

export default function App() {
  const { user, logout } = useAuth();
  const [section, setSection] = useState("books");
  const [books, setBooks] = useState([]);
  const [authors, setAuthors] = useState([]);
  const [tags, setTags] = useState([]);
  const [stats, setStats] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("");
  const [authorFilter, setAuthorFilter] = useState("");
  const [tag, setTag] = useState("");
  const [read, setRead] = useState("");
  const [sort, setSort] = useState("createdAt");
  const [order, setOrder] = useState("asc");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [bookFormOpen, setBookFormOpen] = useState(false);
  const [editingBookId, setEditingBookId] = useState(null);
  const [bookForm, setBookForm] = useState(blankBook);
  const [savingBook, setSavingBook] = useState(false);
  const [pendingBookIds, setPendingBookIds] = useState([]);
  const [authorForm, setAuthorForm] = useState({ name: "", born: "" });
  const [editingAuthorId, setEditingAuthorId] = useState(null);
  const [savingAuthor, setSavingAuthor] = useState(false);

  const query = useCallback((requestedPage = page) => ({
    sort,
    order,
    page: requestedPage,
    limit: pageSize,
    ...(search.trim() ? { q: search.trim() } : {}),
    ...(genre ? { genre } : {}),
    ...(authorFilter ? { author: authorFilter } : {}),
    ...(read ? { read } : {}),
    ...(tag ? { tag } : {}),
  }), [page, sort, order, search, genre, authorFilter, read, tag]);

  const loadAll = useCallback(async (requestedPage = page) => {
    const [bookResult, statsResult, authorResult, tagResult] = await Promise.all([
      getBooks(query(requestedPage)),
      getStats(),
      getAuthors(),
      getTags(),
    ]);
    const lastPage = Math.max(1, bookResult.pagination.totalPages);
    const validPage = Math.min(requestedPage, lastPage);
    if (validPage !== requestedPage) {
      const corrected = await getBooks(query(validPage));
      setBooks(corrected.data);
      setPagination(corrected.pagination);
      setPage(validPage);
    } else {
      setBooks(bookResult.data);
      setPagination(bookResult.pagination);
    }
    setStats(statsResult);
    setAuthors(authorResult);
    setTags(tagResult);
  }, [page, query]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getBooks(query(), { signal: controller.signal }),
      getStats({ signal: controller.signal }),
      getAuthors({ signal: controller.signal }),
      getTags({ signal: controller.signal }),
    ]).then(([bookResult, statsResult, authorResult, tagResult]) => {
      setBooks(bookResult.data);
      setPagination(bookResult.pagination);
      setStats(statsResult);
      setAuthors(authorResult);
      setTags(tagResult);
    }).catch(requestError => {
      if (requestError.name !== "AbortError") setError(errorState(requestError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [query]);

  function changeFilter(setter, value) {
    setLoading(true);
    setError(null);
    setter(value);
    setPage(1);
  }

  function beginBookEdit(book) {
    setEditingBookId(book.id);
    setBookForm({
      title: book.title,
      author: book.author?.id || "",
      year: String(book.year),
      genre: book.genre,
      read: book.read,
      rating: book.rating ?? "",
      tags: (book.tags || []).join(", "),
    });
    setBookFormOpen(true);
  }

  async function submitBook(event) {
    event.preventDefault();
    setSavingBook(true);
    setError(null);
    const data = {
      ...bookForm,
      year: Number(bookForm.year),
      rating: bookForm.read && bookForm.rating !== "" ? Number(bookForm.rating) : null,
      tags: bookForm.tags.split(",").map(value => value.trim()).filter(Boolean),
    };
    try {
      if (editingBookId) await updateBook(editingBookId, data);
      else await createBook(data);
      setBookForm(blankBook);
      setEditingBookId(null);
      setBookFormOpen(false);
      setPage(1);
      await loadAll(1);
    } catch (requestError) {
      setError(errorState(requestError));
    } finally {
      setSavingBook(false);
    }
  }

  async function mutateBook(bookId, request) {
    setPendingBookIds(ids => [...ids, bookId]);
    setError(null);
    try {
      await request();
      await loadAll();
    } catch (requestError) {
      setError(errorState(requestError));
    } finally {
      setPendingBookIds(ids => ids.filter(id => id !== bookId));
    }
  }

  async function navigatePage(nextPage) {
    setLoading(true);
    setError(null);
    try {
      const result = await getBooks(query(nextPage));
      setBooks(result.data);
      setPagination(result.pagination);
      setPage(nextPage);
    } catch (requestError) {
      setError(errorState(requestError));
    } finally {
      setLoading(false);
    }
  }

  async function submitAuthor(event) {
    event.preventDefault();
    setSavingAuthor(true);
    setError(null);
    const data = {
      name: authorForm.name,
      born: authorForm.born ? Number(authorForm.born) : null,
    };
    try {
      if (editingAuthorId) await updateAuthor(editingAuthorId, data);
      else await createAuthor(data);
      setAuthorForm({ name: "", born: "" });
      setEditingAuthorId(null);
      await loadAll();
    } catch (requestError) {
      setError(errorState(requestError));
    } finally {
      setSavingAuthor(false);
    }
  }

  async function removeAuthor(author) {
    if (!window.confirm(`Delete ${author.name}?`)) return;
    setError(null);
    try {
      await deleteAuthor(author.id);
      await loadAll();
    } catch (requestError) {
      setError(errorState(requestError));
    }
  }

  return (
    <div>
      <header>
        <h1>Reading List</h1>
        <p>Manage your personal book collection</p>
        <div className="signed-in-user">
          <span>{user.email} · {user.role}</span>
          <button type="button" onClick={logout}>Log out</button>
        </div>
      </header>
      <main>
        <nav className="section-nav" aria-label="Reading list sections">
          <button type="button" onClick={() => setSection("books")}>Books</button>
          <button type="button" onClick={() => setSection("authors")}>Authors</button>
          <button type="button" onClick={() => setSection("tags")}>Tags</button>
        </nav>

        {error && (
          <div role="alert" className="error-message">
            <p>{error.message}</p>
            {error.details.length > 0 && <ul>{error.details.map((detail, i) => <li key={i}>{detail}</li>)}</ul>}
          </div>
        )}

        {section === "books" && (
          <>
            <h2>My Library</h2>
            <button type="button" onClick={() => {
              setBookFormOpen(open => !open);
              setEditingBookId(null);
              setBookForm(blankBook);
            }}>{bookFormOpen ? "Cancel" : "+ Add New Book"}</button>
            {bookFormOpen && (
              <form onSubmit={submitBook} className="book-form">
                <h3>{editingBookId ? "Edit Book" : "Add New Book"}</h3>
                <input placeholder="Book title" value={bookForm.title} onChange={event => setBookForm({ ...bookForm, title: event.target.value })} required maxLength="100" />
                <select value={bookForm.author} onChange={event => setBookForm({ ...bookForm, author: event.target.value })} required>
                  <option value="">Choose author</option>
                  {authors.map(author => <option key={author.id} value={author.id}>{author.name}</option>)}
                </select>
                <input type="number" placeholder="Year" min="1000" max={new Date().getFullYear()} value={bookForm.year} onChange={event => setBookForm({ ...bookForm, year: event.target.value })} required />
                <select value={bookForm.genre} onChange={event => setBookForm({ ...bookForm, genre: event.target.value })}>
                  {genres.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
                <label><input type="checkbox" checked={bookForm.read} onChange={event => setBookForm({ ...bookForm, read: event.target.checked, rating: event.target.checked ? bookForm.rating : "" })} /> Read</label>
                {bookForm.read && (
                  <select value={bookForm.rating} onChange={event => setBookForm({ ...bookForm, rating: event.target.value })}>
                    <option value="">No rating</option>
                    {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value} stars</option>)}
                  </select>
                )}
                <input placeholder="Tags, separated by commas (up to 5)" value={bookForm.tags} onChange={event => setBookForm({ ...bookForm, tags: event.target.value })} />
                <button type="submit" disabled={savingBook}>{savingBook ? "Saving…" : "Save book"}</button>
              </form>
            )}

            {stats && (
              <section className="stats-grid">
                {[["Total books", stats.total], ["Read", stats.read], ["Unread", stats.unread], ["Average rating", stats.averageRating ?? "N/A"]].map(([label, value]) => (
                  <article className="stat-card" key={label}><h3>{label}</h3><p>{value}</p></article>
                ))}
              </section>
            )}

            <section className="filters" aria-label="Filter books">
              <input type="search" placeholder="Search book title" value={search} onChange={event => changeFilter(setSearch, event.target.value)} />
              <select aria-label="Filter by author" value={authorFilter} onChange={event => changeFilter(setAuthorFilter, event.target.value)}>
                <option value="">All authors</option>
                {authors.map(author => <option key={author.id} value={author.id}>{author.name}</option>)}
              </select>
              <select aria-label="Filter by genre" value={genre} onChange={event => changeFilter(setGenre, event.target.value)}>
                <option value="">All genres</option>
                {genres.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
              <select aria-label="Filter by reading status" value={read} onChange={event => changeFilter(setRead, event.target.value)}>
                <option value="">All books</option><option value="true">Read</option><option value="false">Unread</option>
              </select>
              <select aria-label="Filter by tag" value={tag} onChange={event => changeFilter(setTag, event.target.value)}>
                <option value="">All tags</option>
                {tags.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
              <select aria-label="Sort books" value={sort} onChange={event => changeFilter(setSort, event.target.value)}>
                {["title", "year", "rating", "createdAt"].map(value => <option key={value} value={value}>Sort: {value}</option>)}
              </select>
              <select aria-label="Sort direction" value={order} onChange={event => changeFilter(setOrder, event.target.value)}>
                <option value="asc">Ascending</option><option value="desc">Descending</option>
              </select>
            </section>

            {loading ? <p>Loading books…</p> : books.length === 0 ? <p>No books found.</p> : (
              <div className="books-grid">
                {books.map(book => {
                  const busy = pendingBookIds.includes(book.id);
                  return (
                    <article className="book-card" key={book.id}>
                      <h3>{book.title}</h3>
                      <p>Author: {book.author?.name || "Unknown"}</p>
                      <p>Year: {book.year} · {book.genre}</p>
                      <p>{book.read ? "Read" : "Unread"} · Rating: {book.rating ?? "—"}</p>
                      <p>{(book.tags || []).map(value => <button className="tag-chip" key={value} type="button" onClick={() => changeFilter(setTag, value)}>#{value}</button>)}</p>
                      {book.read && (
                        <select disabled={busy} aria-label={`Rating for ${book.title}`} value={book.rating ?? ""} onChange={event => mutateBook(book.id, () => patchBook(book.id, { rating: event.target.value ? Number(event.target.value) : null }))}>
                          <option value="">No rating</option>
                          {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value} stars</option>)}
                        </select>
                      )}
                      <div className="book-actions">
                        <button type="button" disabled={busy} onClick={() => mutateBook(book.id, () => patchBook(book.id, { read: !book.read, rating: book.read ? null : book.rating }))}>{book.read ? "Mark unread" : "Mark read"}</button>
                        <button type="button" disabled={busy} onClick={() => beginBookEdit(book)}>Edit</button>
                        <button type="button" disabled={busy} className="delete-button" onClick={() => window.confirm("Delete this book?") && mutateBook(book.id, () => deleteBook(book.id))}>Delete</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {pagination?.totalPages > 1 && (
              <div className="pagination">
                <button type="button" disabled={page <= 1 || loading} onClick={() => navigatePage(page - 1)}>Previous</button>
                <span>Page {pagination.currentPage} of {pagination.totalPages} · {pagination.totalBooks} books</span>
                <button type="button" disabled={page >= pagination.totalPages || loading} onClick={() => navigatePage(page + 1)}>Next</button>
              </div>
            )}
          </>
        )}

        {section === "authors" && (
          <>
            <h2>Authors</h2>
            <form className="book-form" onSubmit={submitAuthor}>
              <h3>{editingAuthorId ? "Edit author" : "Add author"}</h3>
              <input placeholder="Author name" value={authorForm.name} onChange={event => setAuthorForm({ ...authorForm, name: event.target.value })} required />
              <input type="number" placeholder="Birth year (optional)" min="1000" max={new Date().getFullYear()} value={authorForm.born} onChange={event => setAuthorForm({ ...authorForm, born: event.target.value })} />
              <button type="submit" disabled={savingAuthor}>{savingAuthor ? "Saving…" : editingAuthorId ? "Save author" : "Add author"}</button>
            </form>
            {loading ? <p>Loading authors…</p> : authors.length === 0 ? <p>No authors yet.</p> : (
              <div className="books-grid">
                {authors.map(author => (
                  <article className="book-card" key={author.id}>
                    <h3>{author.name}</h3>
                    <p>Born: {author.born || "Unknown"}</p>
                    <div className="book-actions">
                      {user.role === "admin" && (
                        <>
                          <button type="button" onClick={() => { setEditingAuthorId(author.id); setAuthorForm({ name: author.name, born: author.born || "" }); }}>Edit</button>
                          <button type="button" className="delete-button" onClick={() => removeAuthor(author)}>Delete</button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {section === "tags" && (
          <>
            <h2>Tags</h2>
            {loading ? <p>Loading tags…</p> : tags.length === 0 ? <p>No tags yet. Add tags to books to see them here.</p> : (
              <div className="books-grid">
                {tags.map(item => (
                  <button className="tag-summary" type="button" key={item.name} onClick={() => { setSection("books"); changeFilter(setTag, item.name); }}>
                    #{item.name}<small>{item.count} {item.count === 1 ? "book" : "books"}</small>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
