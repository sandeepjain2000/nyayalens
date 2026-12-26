import { Link } from 'react-router-dom'
import { Container, PageHeader } from '../components/ui'
import { useDocumentTitle } from '../lib/hooks'
import { OPINION_NOTE } from './shared'

export default function Guidelines() {
  useDocumentTitle('Community guidelines')
  return (
    <>
      <PageHeader eyebrow="Community" title="Community guidelines">Discussion here is meant to be reasoned, sourced and civil.</PageHeader>
      <Container className="py-10">
        <div className="reading max-w-3xl space-y-4">
          <p><strong>{OPINION_NOTE}</strong> A comment on NyayaLens is one person's view. An AI observation is a machine-generated prompt for examination. Neither is a finding of any court.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>Argue the law, not the person. Personal attacks, harassment and abuse are removed.</li>
            <li>Back claims with a paragraph reference, a provision or a citation wherever you can. Mark clearly what is your opinion.</li>
            <li>Do not present guesses as established law. Do not post misleading legal information.</li>
            <li>Do not post personal data of private individuals, sealed or confidential material, or requests for legal advice about your own case.</li>
            <li>No spam, advertising or solicitation of clients.</li>
            <li>Use the Report button on anything that breaks these rules. Moderators can hide or lock content and suspend accounts, and every action is logged.</li>
          </ul>
          <p>Sign-in is with Google only. NyayaLens stores a public display name you choose, and does not show your Google name or email address to other users.</p>
          <p><Link className="font-semibold text-navy-700 underline decoration-gold-400" to="/community">Back to discussions</Link></p>
        </div>
      </Container>
    </>
  )
}
