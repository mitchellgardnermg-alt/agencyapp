import Link from "next/link";

export function PublicFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="marketing">
      <header className="marketbar">
        <Link href="/" className="marketbrand"><i>S</i><b>ShiftPilot</b></Link>
        <div className="marketactions">
          <nav className="marketsections">
            <Link href="/#features">Features</Link>
            <Link href="/#pricing">Pricing</Link>
            <Link href="/#faq">FAQ</Link>
          </nav>
          <nav className="marketaccount">
            <Link href="/auth/login">Sign in</Link>
            <Link className="primary" href="/auth/sign-up">Start trial</Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="marketfoot">
        <div>
          <b>ShiftPilot</b>
          <p>Hospitality staffing for UK agencies. Prices in GBP. London time.</p>
        </div>
        <nav>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/dpa">Data processing</Link>
          <Link href="/auth/login">Sign in</Link>
        </nav>
      </footer>
    </div>
  );
}
