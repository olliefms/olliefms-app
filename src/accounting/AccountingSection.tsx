import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Route, Routes } from "react-router";
import { NotFound } from "../app.js";
import { Reading } from "../ui/Reading.js";
import { SideMenu } from "../ui/SideMenu.js";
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

const PAGES = [
  { to: "/accounting", label: "Today", end: true },
  { to: "/accounting/bills", label: "Bills" },
  { to: "/accounting/bills/vendors", label: "Vendors" },
  { to: "/accounting/bills/payments", label: "Bill payments" },
  { to: "/accounting/bank", label: "Bank" },
  { to: "/accounting/reports", label: "Reports" },
  { to: "/accounting/books", label: "Accounts" },
  { to: "/accounting/books/entries", label: "Journal" },
  { to: "/accounting/books/rules", label: "Posting rules" },
  { to: "/accounting/books/closes", label: "Month close" },
];

/** Nothing here works before the books are open, so that is asked first. */
export function AccountingSection() {
  const query = useBooks();
  if (!query.data)
    return (
      <>
        <header className="top">
          <h1>Accounting</h1>
        </header>
        <Reading query={query} what="Accounting">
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
    <SideMenu label="Accounting" items={PAGES}>
      <Routes>
        <Route index element={<Today books={books} />} />
        <Route path="bills" element={<Bills show="open" />} />
        <Route path="bills/vendors" element={<Bills show="vendors" />} />
        <Route path="bills/payments" element={<Bills show="payments" />} />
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
        <Route path="bank" element={<Banks />} />
        <Route path="bank/:id" element={<BankPage part="match" />} />
        <Route path="bank/:id/reconcile" element={<BankPage part="reconcile" />} />
        <Route path="bank/:id/lines" element={<BankPage part="lines" />} />
        <Route path="bank/:id/history" element={<BankPage part="history" />} />
        <Route path="bank/reconciliations/:id" element={<ReconciliationPage />} />
        <Route path="reports" element={<Reports books={books} />} />
        <Route path="books" element={<BooksViews part="accounts" books={books} />} />
        <Route path="books/entries" element={<BooksViews part="entries" books={books} />} />
        <Route path="books/rules" element={<BooksViews part="rules" books={books} />} />
        <Route path="books/closes" element={<BooksViews part="closes" books={books} />} />
        <Route path="books/accounts/:id" element={<AccountPage books={books} />} />
        <Route path="books/entries/:id" element={<EntryPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </SideMenu>
  );
}
