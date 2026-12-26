import { Link } from 'react-router-dom'
import { Container, PageHeader } from '../components/ui'
import { useDocumentTitle } from '../lib/hooks'

const UPDATED = '26 December 2026'
const ISSUES = 'https://github.com/sandeepjain2000/nyayalens/issues'

export function Privacy() {
  useDocumentTitle('Privacy policy')
  return (
    <>
      <PageHeader eyebrow="Legal" title="Privacy policy">Last updated {UPDATED}. NyayaLens is an independent, personal research project.</PageHeader>
      <Container className="py-10">
        <div className="reading max-w-3xl space-y-5 [overflow-wrap:anywhere]">
          <h2 className="text-2xl text-navy-900">Reading the site</h2>
          <p>You can read every case, report and discussion without signing in. The site does not set tracking or advertising cookies. Browsing stores nothing about you on our servers beyond the routine request logs kept by our hosting providers.</p>

          <h2 className="text-2xl text-navy-900">Signing in with Google</h2>
          <p>Sign-in is optional and uses Google only. NyayaLens never sees your Google password. When you sign in, Google tells us your Google account identifier, your email address, your name and your profile picture address. We store:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>your Google account identifier and email address, to recognise you and to protect against abuse. <strong>Your email address and Google name are never shown to other users.</strong></li>
            <li>the public display name you choose (a pseudonym is fine). Until you choose one, a generated name such as "Member-1a2b3c4d" is used.</li>
            <li>your profile picture address. It is shown only if you tick the option to show it.</li>
            <li>a sign-in session token. Only a one-way hash of it is stored, and it is kept in your browser's local storage until you sign out or it expires after 30 days.</li>
          </ul>

          <h2 className="text-2xl text-navy-900">What you post</h2>
          <p>Discussions, comments, reactions, reports and notifications are stored with your display name. Discussions and comments are public. Do not post personal data about other people, confidential material or requests for legal advice. You can delete your own discussions and comments; moderators can hide or remove content that breaks the <Link className="underline decoration-gold-400" to="/community/guidelines">community guidelines</Link>.</p>

          <h2 className="text-2xl text-navy-900">Bot protection and abuse prevention</h2>
          <p>Posting uses Cloudflare Turnstile to tell people from automated programs. Cloudflare processes your browser's signals for that check under its own privacy policy. We also keep short-lived records of how often an account posts, to enforce rate limits, and a log of moderation actions.</p>

          <h2 className="text-2xl text-navy-900">AI features</h2>
          <p>When a signed-in user asks the research assistant a question, the question text and a summary of the catalogue are sent to the DeepSeek API to produce an answer. Do not put personal information in questions. Administrators also send judgment text from public sources to the same service when adding cases.</p>

          <h2 className="text-2xl text-navy-900">Where data is kept and who processes it</h2>
          <ul className="list-disc space-y-1 pl-6">
            <li>The website is hosted on GitHub Pages.</li>
            <li>The application programming interface runs on Cloudflare Workers.</li>
            <li>The database is hosted by Turso.</li>
            <li>Sign-in is provided by Google; AI answers by DeepSeek; source documents, when an administrator stores them, in a private Google Drive.</li>
          </ul>
          <p>We do not sell your data and do not use it for advertising.</p>

          <h2 className="text-2xl text-navy-900">Your choices</h2>
          <p>You can change your display name and avatar setting on the Account page, delete your posts, and sign out at any time. To ask for your account and data to be deleted, or to ask a question about this policy, open an issue at <a className="underline decoration-gold-400" href={ISSUES} target="_blank" rel="noopener noreferrer">{ISSUES}</a> (do not include private information in it) and we will respond.</p>

          <h2 className="text-2xl text-navy-900">Changes</h2>
          <p>If this policy changes, the date at the top changes. Continued use after a change means you accept the updated policy.</p>
        </div>
      </Container>
    </>
  )
}

export function Terms() {
  useDocumentTitle('Terms of service')
  return (
    <>
      <PageHeader eyebrow="Legal" title="Terms of service">Last updated {UPDATED}. By using NyayaLens you agree to these terms.</PageHeader>
      <Container className="py-10">
        <div className="reading max-w-3xl space-y-5 [overflow-wrap:anywhere]">
          <h2 className="text-2xl text-navy-900">What NyayaLens is</h2>
          <p>NyayaLens is an independent legal research and AI-assisted judicial analysis project. It is not affiliated with, or endorsed by, any court or government body. It provides information for research and education.</p>

          <h2 className="text-2xl text-navy-900">No legal advice, no official findings</h2>
          <p>Nothing on NyayaLens is legal advice or a judicial determination. AI-generated analysis can be wrong. Verify everything against the original judgments and authoritative sources. Community discussions are individual opinions, not findings of any court.</p>

          <h2 className="text-2xl text-navy-900">Your account and conduct</h2>
          <ul className="list-disc space-y-1 pl-6">
            <li>You sign in with your own Google account and are responsible for what you post.</li>
            <li>Follow the <Link className="underline decoration-gold-400" to="/community/guidelines">community guidelines</Link>: argue the law, not the person; do not post spam, abuse, personal data of private individuals or confidential material.</li>
            <li>Do not attempt to disrupt the service, bypass its protections, or collect its content in bulk by automated means.</li>
            <li>Moderators may hide or remove content and suspend accounts that break these terms.</li>
          </ul>

          <h2 className="text-2xl text-navy-900">Content</h2>
          <p>You keep ownership of what you post and give NyayaLens permission to display it on the site. Judgments are linked to their public sources; NyayaLens does not republish them. Source documents an administrator stores are kept privately for analysis.</p>

          <h2 className="text-2xl text-navy-900">No warranty</h2>
          <p>The service is provided as is, without warranties of any kind, and may change, be unavailable or be discontinued at any time. To the extent the law allows, the operator is not liable for loss arising from use of the site or reliance on its content.</p>

          <h2 className="text-2xl text-navy-900">Contact</h2>
          <p>Questions or removal requests: <a className="underline decoration-gold-400" href={ISSUES} target="_blank" rel="noopener noreferrer">{ISSUES}</a>. See also the <Link className="underline decoration-gold-400" to="/privacy">privacy policy</Link>.</p>
        </div>
      </Container>
    </>
  )
}
