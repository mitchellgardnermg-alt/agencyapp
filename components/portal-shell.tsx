"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Building2, CalendarClock, CalendarDays, CircleDollarSign, FileCheck2, Inbox, LayoutDashboard, Menu, ShieldCheck, UserRound, Users, WalletCards, X } from "lucide-react";
import { signOut } from "@/app/auth/login/actions";

type Portal = "agency" | "employee" | "client";

const NAV: Record<Portal, { href: string; label: string; icon: typeof LayoutDashboard }[]> = {
  agency: [
    { href: "/agency/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/agency/bookings", label: "Bookings", icon: CalendarDays },
    { href: "/agency/people", label: "People", icon: Users },
    { href: "/agency/clients", label: "Clients", icon: Building2 },
    { href: "/agency/timesheets", label: "Timesheets", icon: FileCheck2 },
    { href: "/agency/compliance", label: "Compliance", icon: ShieldCheck },
    { href: "/agency/finance", label: "Finance", icon: WalletCards },
  ],
  employee: [
    { href: "/employee/dashboard", label: "Home", icon: LayoutDashboard },
    { href: "/employee/offers", label: "Offers", icon: Inbox },
    { href: "/employee/schedule", label: "Schedule", icon: CalendarDays },
    { href: "/employee/availability", label: "Availability", icon: CalendarClock },
    { href: "/employee/earnings", label: "Earnings", icon: CircleDollarSign },
    { href: "/employee/profile", label: "Profile", icon: UserRound },
  ],
  client: [
    { href: "/client/dashboard", label: "Overview", icon: LayoutDashboard },
    { href: "/client/bookings", label: "Bookings", icon: CalendarDays },
    { href: "/client/timesheets", label: "Approve hours", icon: FileCheck2 },
    { href: "/client/invoices", label: "Invoices", icon: WalletCards },
  ],
};

function isActive(path: string, href: string) {
  if (href.endsWith("/dashboard")) return path === href;
  return path === href || path.startsWith(`${href}/`);
}

export function PortalShell({
  portal,
  agencyName,
  personName,
  roleLabel,
  children,
}: {
  portal: Portal;
  agencyName: string;
  personName: string;
  roleLabel: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = NAV[portal];
  const current = links.find((link) => isActive(path, link.href));

  return (
    <div className={portal === "employee" ? "shell with-tabbar" : "shell"}>
      <aside className={open ? "open" : ""}>
        <div className="brand">
          <i>S</i>
          <div><b>ShiftPilot</b><span>Hospitality staffing</span></div>
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)}><X /></button>
        </div>
        <div className="workspace">
          <small>{roleLabel}</small>
          <b>{agencyName}</b>
        </div>
        <p className="menulabel">MAIN MENU</p>
        <nav>
          {links.map((link) => (
            <Link key={link.href} className={isActive(path, link.href) ? "active" : ""} href={link.href} onClick={() => setOpen(false)}>
              <link.icon />
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="asidefoot">
          {portal === "agency" && <Link href="/agency/settings">Settings</Link>}
          <form action={signOut}><button type="submit">Sign out</button></form>
          <div className="user">
            <i>{initials(personName)}</i>
            <div><b>{personName}</b><span>{roleLabel}</span></div>
          </div>
        </div>
      </aside>
      <main>
        <header>
          <button className="hamb" type="button" aria-label="Open menu" onClick={() => setOpen(true)}><Menu /></button>
          <div>
            <div className="crumb"><span>{agencyName}</span><b>/</b><span>{current?.label ?? "Workspace"}</span></div>
            <h1>{current?.label ?? "Workspace"}</h1>
          </div>
        </header>
        <section className="content">{children}</section>
        {portal === "employee" && (
          <nav className="bottomnav" aria-label="Worker">
            {links.map((link) => (
              <Link key={link.href} className={isActive(path, link.href) ? "active" : ""} href={link.href}>
                <link.icon />
                {link.label}
              </Link>
            ))}
          </nav>
        )}
      </main>
    </div>
  );
}

function initials(name: string) {
  return name.split(" ").map((part) => part[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "SP";
}
