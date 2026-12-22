"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Bell, Building2, CalendarClock, CalendarDays, CalendarRange, CircleDollarSign, FileCheck2, Inbox, LayoutDashboard, Menu, ScrollText, ShieldCheck, UserRound, Users, WalletCards, X } from "lucide-react";
import { signOut } from "@/app/auth/login/actions";
import { exitCreatorTestAccount } from "@/app/creator/actions";

type Portal = "agency" | "employee" | "client";

const NAV: Record<Portal, { href: string; label: string; icon: typeof LayoutDashboard }[]> = {
  agency: [
    { href: "/agency/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/agency/bookings", label: "Bookings", icon: CalendarDays },
    { href: "/agency/rota", label: "Rota", icon: CalendarRange },
    { href: "/agency/people", label: "People", icon: Users },
    { href: "/agency/clients", label: "Clients", icon: Building2 },
    { href: "/agency/timesheets", label: "Timesheets", icon: FileCheck2 },
    { href: "/agency/compliance", label: "Compliance", icon: ShieldCheck },
    { href: "/agency/finance", label: "Finance", icon: WalletCards },
    { href: "/agency/profile", label: "Profile", icon: UserRound },
    { href: "/agency/audit", label: "Audit", icon: ScrollText },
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
    { href: "/client/profile", label: "Profile", icon: UserRound },
  ],
};

function isActive(path: string, href: string, exact: boolean) {
  if (exact) return path === href;
  return path === href || path.startsWith(`${href}/`);
}

function scopedHref(href: string, linkRoot?: string): { href: string; exact: boolean } {
  if (!linkRoot) return { href, exact: href.endsWith("/dashboard") };
  const tail = href.split("/").filter(Boolean).slice(1).join("/");
  if (!tail || tail === "dashboard") return { href: linkRoot, exact: true };
  return { href: `${linkRoot}/${tail}`, exact: false };
}

function agencyLinks(role: string | undefined) {
  if (role === "finance") {
    return NAV.agency.filter((link) => ["/agency/dashboard", "/agency/timesheets", "/agency/finance", "/agency/profile"].includes(link.href));
  }
  if (role === "scheduler") return NAV.agency.filter((link) => link.href !== "/agency/finance" && link.href !== "/agency/audit");
  return NAV.agency;
}

export function PortalShell({
  portal,
  agencyName,
  personName,
  roleLabel,
  role,
  brandColor,
  logoUrl,
  readOnly,
  billingAlert,
  linkRoot,
  creatorHref,
  viewBanner,
  interactiveTest,
  unreadCount = 0,
  personPhotoUrl,
  children,
}: {
  portal: Portal;
  agencyName: string;
  personName: string;
  roleLabel: string;
  role?: string;
  brandColor?: string;
  logoUrl?: string | null;
  readOnly?: boolean;
  billingAlert?: string | null;
  linkRoot?: string;
  creatorHref?: string;
  viewBanner?: { text: string; exitHref: string };
  interactiveTest?: boolean;
  unreadCount?: number;
  personPhotoUrl?: string | null;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links = (portal === "agency" ? agencyLinks(role) : NAV[portal]).map((link) => ({ ...link, ...scopedHref(link.href, linkRoot) }));
  const current = links.find((link) => isActive(path, link.href, link.exact));
  const notesHref = portal === "employee" ? "/employee/notifications" : portal === "client" ? "/client/notifications" : "/agency/notifications";

  return (
    <div className={portal === "employee" ? "shell with-tabbar" : "shell"} style={{ "--blue": brandColor || "#2865e8" } as React.CSSProperties}>
      <aside className={open ? "open" : ""}>
        <div className="brand">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="brandlogo" src={logoUrl} alt="" />
          ) : (
            <i>{agencyName.slice(0, 1).toUpperCase()}</i>
          )}
          <div><b>{agencyName}</b><span>Hospitality staffing</span></div>
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)}><X /></button>
        </div>
        <div className="workspace">
          <small>{roleLabel}</small>
          <b>{agencyName}</b>
        </div>
        <p className="menulabel">MAIN MENU</p>
        <nav>
          {links.map((link) => (
            <Link key={link.href} className={isActive(path, link.href, link.exact) ? "active" : ""} href={link.href} onClick={() => setOpen(false)}>
              <link.icon />
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="asidefoot">
          {creatorHref && <Link href={creatorHref}>Creator view</Link>}
          {portal === "agency" && !linkRoot && <Link href="/agency/settings">Settings</Link>}
          <form action={signOut}><button type="submit">Sign out</button></form>
          <div className="user">
            {personPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={personPhotoUrl} alt="" />
            ) : (
              <i>{initials(personName)}</i>
            )}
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
          {!linkRoot && (
            <Link className="bell" href={notesHref} aria-label={unreadCount ? `${unreadCount} unread notifications` : "Notifications"}>
              <Bell />
              {unreadCount > 0 && <span className="count">{unreadCount > 9 ? "9+" : unreadCount}</span>}
            </Link>
          )}
        </header>
        <section className="content">
          {viewBanner && (
            <div className="creatorbanner">
              <p>{viewBanner.text}</p>
              <Link href={viewBanner.exitHref}>Exit</Link>
            </div>
          )}
          {interactiveTest && (
            <div className="creatorbanner">
              <p><b>Interactive creator test</b> — changes are saved to this test account.</p>
              <form action={exitCreatorTestAccount}><button type="submit">Exit test account</button></form>
            </div>
          )}
          {portal === "agency" && readOnly && <p className="form-error">This agency is read-only until the subscription is active. Clock-in and client approval of hours still work. Open Settings to subscribe.</p>}
          {portal === "agency" && billingAlert && <p className="form-error">{billingAlert}</p>}
          {children}
        </section>
        {portal === "employee" && (
          <nav className="bottomnav" aria-label="Worker">
            {links.map((link) => (
              <Link key={link.href} className={isActive(path, link.href, link.exact) ? "active" : ""} href={link.href}>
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
