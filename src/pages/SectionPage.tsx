import { useEffect } from "react";
import { useTitle } from "../app.js";
import type { Me } from "../auth/session.js";
import { keepSection, type Section } from "../sections.js";

/** Stands in for a section until its own screens are built. */
export function SectionPage({ me, section }: { me: Me; section: Section }) {
  useTitle(section.label);
  useEffect(() => keepSection(me, section), [me, section]);
  return (
    <>
      <h1>{section.label}</h1>
      <p className="lead">This section isn't built yet. It will open on the work that needs you today.</p>
    </>
  );
}
