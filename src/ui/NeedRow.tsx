import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "./Icon.js";

/** One thing that needs somebody: what, the facts to judge it by, and what can be done here. */
export function NeedRow(props: {
  to: string;
  title: string;
  tone: string;
  facts: (string | false | null | undefined)[];
  children?: ReactNode;
}) {
  const { to, title, tone, facts, children } = props;
  return (
    <li className={`need tone-${tone}`}>
      <span className="mark">
        <Icon name={tone === "bad" ? "warn" : "clock"} />
      </span>
      <div>
        <h3>
          <Link to={to}>{title}</Link>
        </h3>
        <p className="muted">{facts.filter(Boolean).join(" ")}</p>
        {children}
      </div>
    </li>
  );
}
