"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { navItems } from "./nav-items";

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function TopNav() {
  const pathname = usePathname();

  return (
    <header className="top-nav">
      <div className="top-nav-inner">
        <Link href="/" className="brand-mark" aria-label="FoodLoop AI — Dashboard">
          <span className="brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 8c0-2.5 2-4 5-4s5 1.5 5 4c0 1.5-1 2.5-2 3.5V20H9v-8.5C8 10.5 7 9.5 7 8Z" />
              <path d="M9 15h6M12 4V2" />
            </svg>
          </span>
          <span>FoodLoop <span style={{ color: "#c2410c" }}>AI</span></span>
        </Link>

        <nav aria-label="Navigasi utama" className="top-nav-links">
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className="top-nav-link"
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
