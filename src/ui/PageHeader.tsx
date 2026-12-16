import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";

export type Crumb = { label: string; to?: string };

export function PageHeader({ crumbs, title, description, children }: {
  crumbs: Crumb[];
  title: string;
  description?: string;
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

  return (
    <>
      <div className="stick-sentinel" ref={sentinel} />
      <header className={`page-head${stuck ? " is-stuck" : ""}`}>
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
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {children && <div className="page-head-actions">{children}</div>}
      </header>
    </>
  );
}
