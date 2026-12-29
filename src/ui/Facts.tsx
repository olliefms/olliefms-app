import type { ReactNode } from "react";

/** What a record says, a group for each subject: beside each other where there is room. */
export const FactGroups = ({ children }: { children: ReactNode }) => (
  <div className="fact-groups">{children}</div>
);

/** Facts on one subject. A group with nothing known doesn't show. */
export const FactGroup = ({ title, children }: { title?: string; children: ReactNode }) => (
  <div className="fact-group">
    {title && <h3>{title}</h3>}
    <dl className="facts">{children}</dl>
  </div>
);

/** One fact, or nothing at all where it isn't known. */
export const Fact = ({ name, children }: { name: string; children: ReactNode }) =>
  children || children === 0 ? (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  ) : null;
