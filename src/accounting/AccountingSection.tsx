import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef } from "react";
import { NavLink, Route, Routes } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { Reading } from "../ui/Reading.js";
import { BankPage, Banks, ReconciliationPage } from "./Bank.js";
import { BillForm, EditBill } from "./BillForm.js";
import { BillPage, BillPaymentPage, Bills, VendorPage } from "./Bills.js";
import { AccountPage, BooksViews, EntryForm, EntryPage } from "./Books.js";
import type { Books } from "./model.js";
import { PayBills } from "./PayForm.js";
import { useBooks, useWritesBooks } from "./queries.js";
import { Reports } from "./Reports.js";
import { NotOpen } from "./Setup.js";
import { Today } from "./Today.js";

const VIEWS = { "": "Today", bills: "Bills", bank: "Bank", reports: "Reports", books: "Books" };

function View({ view, children }: { view: keyof typeof VIEWS; children: ReactNode }) {
  useTitle(view ? `Accounting: ${VIEWS[view].toLowerCase()}` : "Accounting");
  return (
    <>
      <header className="top">
        <h1>Accounting</h1>
        <nav className="views" aria-label="What to look at">
          {Object.entries(VIEWS).map(([key, words]) => (
            <NavLink key={key} to={key ? `/accounting/${key}` : "/accounting"} end={!key}>
              {words}
            </NavLink>
          ))}
        </nav>
      </header>
      {children}
    </>
  );
}

/** Nothing here works before the books are open, so that is asked first. */
export function AccountingSection() {
  const query = useBooks();
  if (!query.data)
    return (
      <>
        <header className="top">
          <h1>Accounting</h1>
        </header>
        <Reading query={query} what="The books">
          <NotOpen />
        </Reading>
      </>
    );
  return <Open books={query.data} />;
}
function Open({ books }: { books: Books }) {
  const writes = useWritesBooks();
  const queries = useQueryClient();
  const { waiting } = books.posting;
  const was = useRef(waiting);
  // No event says that a record was posted, so figures read while some waited are read again as they go in.
  useEffect(() => {
    if (waiting < was.current)
      queries.invalidateQueries({
        queryKey: ["accounting"],
        predicate: ({ queryKey }) => queryKey[1] !== "books",
      });
    was.current = waiting;
  }, [waiting, queries]);
  return (
    <Routes>
      <Route
        index
        element={
          <View view="">
            <Today books={books} />
          </View>
        }
      />
      <Route
        path="bills"
        element={
          <View view="bills">
            <Bills show="open" />
          </View>
        }
      />
      <Route
        path="bills/vendors"
        element={
          <View view="bills">
            <Bills show="vendors" />
          </View>
        }
      />
      <Route
        path="bills/payments"
        element={
          <View view="bills">
            <Bills show="payments" />
          </View>
        }
      />
      <Route path="bills/vendors/:id" element={<VendorPage />} />
      <Route path="bills/payments/:id" element={<BillPaymentPage />} />
      <Route path="bills/:id" element={<BillPage />} />
      {writes && (
        <>
          <Route path="bills/new" element={<BillForm />} />
          <Route path="bills/pay" element={<PayBills />} />
          <Route path="bills/:id/edit" element={<EditBill />} />
          <Route path="books/entries/new" element={<EntryForm books={books} />} />
        </>
      )}
      <Route
        path="bank"
        element={
          <View view="bank">
            <Banks />
          </View>
        }
      />
      <Route path="bank/:id" element={<BankPage part="match" />} />
      <Route path="bank/:id/reconcile" element={<BankPage part="reconcile" />} />
      <Route path="bank/:id/lines" element={<BankPage part="lines" />} />
      <Route path="bank/:id/history" element={<BankPage part="history" />} />
      <Route path="bank/reconciliations/:id" element={<ReconciliationPage />} />
      <Route
        path="reports"
        element={
          <View view="reports">
            <Reports books={books} />
          </View>
        }
      />
      <Route
        path="books"
        element={
          <View view="books">
            <BooksViews part="accounts" books={books} />
          </View>
        }
      />
      <Route
        path="books/entries"
        element={
          <View view="books">
            <BooksViews part="entries" books={books} />
          </View>
        }
      />
      <Route
        path="books/rules"
        element={
          <View view="books">
            <BooksViews part="rules" books={books} />
          </View>
        }
      />
      <Route
        path="books/closes"
        element={
          <View view="books">
            <BooksViews part="closes" books={books} />
          </View>
        }
      />
      <Route path="books/accounts/:id" element={<AccountPage books={books} />} />
      <Route path="books/entries/:id" element={<EntryPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
