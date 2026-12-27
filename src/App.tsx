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
import Compare from './pages/Compare'
import { Privacy, Terms } from './pages/Legal'
import CommunityHome from './community/CommunityHome'
import DiscussionNew from './community/DiscussionNew'
import DiscussionView from './community/DiscussionView'
import Account from './community/Account'
import Notifications from './community/Notifications'
import Moderation from './community/Moderation'
import Guidelines from './community/Guidelines'
import AiWindow from './ai/AiWindow'
import CaseLibrary from './admin/CaseLibrary'
import Storage from './admin/Storage'
import AuthCallback from './auth/AuthCallback'
import ComingSoon from './pages/ComingSoon'
import { ACCOUNT_FEATURES_ENABLED } from './lib/features'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="case/:id" element={<CaseDetail />} />
        <Route path="tracker" element={<Tracker />} />
        <Route path="tracker/:caseId" element={<Tracker />} />
        <Route path="compare/:caseId" element={<Compare />} />
        <Route path="analysis" element={<Analysis />} />
        <Route path="analysis/:id" element={<Report />} />
        <Route path="provision/:id" element={<ProvisionPage />} />
        <Route path="resources" element={<Resources />} />
        <Route path="research" element={<Research />} />
        <Route path="auth/callback" element={<AuthCallback />} />
        {ACCOUNT_FEATURES_ENABLED ? (
          <>
            <Route path="ask" element={<AiWindow />} />
            <Route path="community" element={<CommunityHome />} />
            <Route path="community/new" element={<DiscussionNew />} />
            <Route path="community/d/:id" element={<DiscussionView />} />
            <Route path="community/guidelines" element={<Guidelines />} />
            <Route path="account" element={<Account />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="moderation" element={<Moderation />} />
          </>
        ) : (
          <>
            <Route path="ask" element={<ComingSoon title="Ask NyayaLens" />} />
            <Route path="community/*" element={<ComingSoon title="Community Discussions" />} />
            <Route path="account" element={<ComingSoon title="Your account" />} />
            <Route path="notifications" element={<ComingSoon title="Notifications" />} />
            <Route path="moderation" element={<ComingSoon title="Moderation" />} />
          </>
        )}
        <Route path="admin/cases" element={<CaseLibrary />} />
        <Route path="admin/storage" element={<Storage />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="terms" element={<Terms />} />
        <Route path="about" element={<About />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
