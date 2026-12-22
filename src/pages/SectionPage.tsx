import { useEffect } from "react";
import { useTitle } from "../app.js";
import { keepSection, type Section } from "../sections.js";

/** Stands in for a section until its own screens are built. */
export function SectionPage({ section }: { section: Section }) {
  useTitle(section.label);
  useEffect(() => keepSection(section), [section]);
  return (
    <>
      <h1>{section.label}</h1>
      <p className="lead">This section isn't built yet. It will open on the work that needs you today.</p>
    </>
  );
}
