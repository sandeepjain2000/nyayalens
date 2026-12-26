import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import Home from './pages/Home'
import Search from './pages/Search'
import CaseDetail from './pages/CaseDetail'
import Tracker from './pages/Tracker'
import Analysis from './pages/Analysis'
import Report from './pages/Report'
import ProvisionPage from './pages/Provision'
import Resources from './pages/Resources'
import Research from './pages/Research'
import About from './pages/About'
import NotFound from './pages/NotFound'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="case/:id" element={<CaseDetail />} />
        <Route path="tracker" element={<Tracker />} />
        <Route path="tracker/:caseId" element={<Tracker />} />
        <Route path="analysis" element={<Analysis />} />
        <Route path="analysis/:id" element={<Report />} />
        <Route path="provision/:id" element={<ProvisionPage />} />
        <Route path="resources" element={<Resources />} />
        <Route path="research" element={<Research />} />
        <Route path="about" element={<About />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
