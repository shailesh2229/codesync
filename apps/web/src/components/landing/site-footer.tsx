import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { CONTACT_EMAIL, REPO_URL } from "@/lib/config";
import { GithubIcon } from "@/components/app/github-icon";

export function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.06] px-5 py-10 text-sm text-foreground/65">
      <div className="mx-auto grid max-w-6xl gap-8 sm:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs leading-relaxed">A collaborative code editor and interview workspace. Next.js · Express · Yjs · Socket.IO · PostgreSQL.</p>
        </div>
        <div>
          <p className="mb-3 font-medium text-foreground">Product</p>
          <ul className="grid gap-2">
            <li><Link href="/demo" className="hover:text-foreground">Live demo</Link></li>
            <li><Link href="/#features" className="hover:text-foreground">Features</Link></li>
            <li><Link href="/#interviews" className="hover:text-foreground">Interview mode</Link></li>
            <li><Link href="/#faq" className="hover:text-foreground">FAQ</Link></li>
          </ul>
        </div>
        <div>
          <p className="mb-3 font-medium text-foreground">Resources</p>
          <ul className="grid gap-2">
            <li><Link href="/docs" className="hover:text-foreground">Documentation</Link></li>
            {REPO_URL && (
              <li>
                <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-foreground" data-testid="footer-github">
                  <GithubIcon className="size-3.5" aria-hidden="true" /> GitHub
                </a>
              </li>
            )}
            <li><Link href="/privacy" className="hover:text-foreground">Privacy</Link></li>
            <li>{CONTACT_EMAIL ? <a href={`mailto:${CONTACT_EMAIL}`} className="hover:text-foreground">Contact</a> : <Link href="/contact" className="hover:text-foreground">Contact</Link>}</li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
