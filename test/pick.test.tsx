// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { byName, type Choice, Pick } from "../src/ui/Pick.js";

let arrive = (_name: string) => {};
function Form() {
  const [name, setName] = useState("Current");
  arrive = setName;
  const was = { id: "truck:1", label: name };
  const [unit, setUnit] = useState<Choice | undefined>(was);
  return (
    <QueryClientProvider client={queries}>
      <p>{name}</p>
      <Pick label="Truck" of="t" value={byName(unit, was)} onChange={setUnit} find={async () => []} />
    </QueryClientProvider>
  );
}
const queries = new QueryClient();

it("keeps what is typed at the moment the chosen one's name arrives", async () => {
  const at = document.body.appendChild(document.createElement("div"));
  createRoot(at).render(<Form />);
  await vi.waitFor(() => expect(at.querySelector("input")?.value).toBe("Current"));
  const box = at.querySelector("input") as HTMLInputElement;
  const typed = new Promise<void>((done) => {
    // Right after the name is on the page, before anything React left for later.
    new MutationObserver(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "V9");
      box.dispatchEvent(new Event("input", { bubbles: true }));
      done();
    }).observe(at.querySelector("p") as Node, { characterData: true, childList: true, subtree: true });
  });
  arrive("Truck 101");
  await typed;
  await new Promise((r) => setTimeout(r, 50));
  expect(box.value).toBe("V9");
});
