import type { Metadata } from "next";
import Link from "next/link";
import { ProsePage, Section } from "@/components/landing/prose-page";
import { CONTACT_EMAIL, REPO_URL } from "@/lib/config";

export const metadata: Metadata = { title: "Contact · CodeSync" };

export default function ContactPage() {
  return (
    <ProsePage eyebrow="Contact" title="Get in touch">
      <Section title="Questions and feedback">
        {CONTACT_EMAIL ? (
          <p>Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        ) : (
          <p>This server has no contact address configured. The operator can set <code>NEXT_PUBLIC_CONTACT_EMAIL</code>.</p>
        )}
        {REPO_URL && <p>Bugs and feature requests are welcome as <a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">GitHub issues</a>.</p>}
        <p>Looking for how something works? Start with the <Link href="/docs">documentation</Link>.</p>
      </Section>
    </ProsePage>
  );
}
