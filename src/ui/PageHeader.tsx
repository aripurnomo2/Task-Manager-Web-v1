import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "./Button";

export type Crumb = { label: string; to?: string };

export function PageHeader({ crumbs, title, description, details, back, children }: {
  crumbs: Crumb[];
  title: ReactNode;
  description?: string;
  /** Information below the title, such as the facts of a ticket. */
  details?: ReactNode;
  /** A Back button before the crumbs; label names where it goes, for screen readers ("Back to <label>"). */
  back?: { label: string; onClick: () => void };
  children?: ReactNode;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  // The sentinel sits right above the header; once it scrolls out, content is passing under the header.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => setStuck(!entries[0].isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A list's column header sticks right below this header, so it needs the header's height while the header is sticky.
  useEffect(() => {
    const head = sentinel.current?.nextElementSibling;
    if (!(head instanceof HTMLElement) || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() => {
      root.setProperty("--stick-top", `${getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0}px`);
    });
    observer.observe(head);
    return () => {
      observer.disconnect();
      root.setProperty("--stick-top", "0px");
    };
  }, []);

  const nav = (
    <nav className="crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${i}-${crumb.label}`}>
              {crumb.to && !last ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current={last ? "page" : undefined}>{crumb.label}</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );

  return (
    <>
      <div className="stick-sentinel" ref={sentinel} />
      <header className={`page-head${stuck ? " is-stuck" : ""}`}>
        {back ? (
          <div className="crumb-row">
            <Button small className="back-btn" onClick={back.onClick}>Back{" "}<span className="vh">to {back.label}</span></Button>
            {nav}
          </div>
        ) : nav}
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
          {details}
        </div>
        {children && <div className="page-head-actions">{children}</div>}
      </header>
    </>
  );
}
