import { Link } from 'react-router-dom'
import { useDocumentTitle } from '../lib/hooks'
import { Container, Empty } from '../components/ui'

export default function NotFound() {
  useDocumentTitle('Page not found')
  return (
    <Container className="py-20">
      <Empty title="That page does not exist">
        <Link to="/" className="font-semibold text-navy-700">Return to the home page</Link> or <Link to="/search" className="font-semibold text-navy-700">search judgments</Link>.
      </Empty>
    </Container>
  )
}
