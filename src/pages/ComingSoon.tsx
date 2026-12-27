import { Link } from 'react-router-dom'
import { useDocumentTitle } from '../lib/hooks'
import { Container, PageHeader } from '../components/ui'

export default function ComingSoon({ title }: { title: string }) {
  useDocumentTitle(title)
  return (
    <>
      <PageHeader eyebrow="Coming soon" title={title}>This feature is not open yet. The rest of NyayaLens works as usual.</PageHeader>
      <Container className="py-12">
        <p className="reading">You can search judgments, follow cases through the courts and read the AI evaluations in the meantime.</p>
        <p className="mt-4"><Link to="/search" className="btn">Search judgments</Link></p>
      </Container>
    </>
  )
}
