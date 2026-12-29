import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { LoadingState } from './components/Feedback'
import { PageErrorBoundary } from './components/PageErrorBoundary'
import { useWorkspace } from './hooks/useWorkspace'
import { NotFoundPage } from './pages/PlaceholderPage'
import HomePage from './site/HomePage'

const BusinessPage = lazy(() => import('./site/BusinessPage'))
const TodayPage = lazy(() => import('./workspace/TodayPage'))
const CustomersPage = lazy(() => import('./workspace/CustomersPage'))
const BriefPage = lazy(() => import('./workspace/BriefPage'))
const LeadsPage = lazy(() => import('./workspace/LeadsPage'))
const SegmentsPage = lazy(() => import('./workspace/SegmentsPage'))
const DataPage = lazy(() => import('./workspace/DataPage'))
const OrdersPage = lazy(() => import('./workspace/OrdersPage'))
const AccuracyPage = lazy(() => import('./workspace/AccuracyPage'))
const PeoplePage = lazy(() => import('./workspace/PeoplePage'))
const ReviewPage = lazy(() => import('./workspace/ReviewPage'))
const EnquiryPage = lazy(() => import('./workspace/EnquiryPage'))
const LivePage = lazy(() => import('./workspace/LivePage'))
const ToolsPage = lazy(() => import('./workspace/ToolsPage'))
const HowPage = lazy(() => import('./workspace/HowPage'))
const AskPage = lazy(() => import('./workspace/AskPage'))
// Detailed analysis screens, reached from "Advanced tools" and the links in a brief.
const AccountsPage = lazy(() => import('./pages/AccountsPage').then((m) => ({ default: m.AccountsPage })))
const CompanyPage = lazy(() => import('./pages/CompanyPage').then((m) => ({ default: m.CompanyPage })))
const TerritoryPage = lazy(() => import('./pages/TerritoryPage'))
const TrajectoryEntryPage = lazy(() => import('./pages/TrajectoryEntryPage'))
const LeadDiscoveryPage = lazy(() => import('./pages/LeadDiscoveryPage'))
const NextNeedPage = lazy(() => import('./pages/NextNeedPage'))
const PathfinderPage = lazy(() => import('./pages/PathfinderPage'))
const CollectionPage = lazy(() => import('./pages/CollectionPage'))

/** Links made before Visits became part of Territory & Segments. */
function OldVisits() {
  return <Navigate replace to={'/segments' + useLocation().search} />
}

function Pages() {
  const context = useWorkspace()
  const { pathname } = useLocation()
  return (
    <PageErrorBoundary resetKey={pathname}>
      <Suspense fallback={<LoadingState message="Loading…" />}>
        <Outlet context={context} />
      </Suspense>
    </PageErrorBoundary>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route index element={<HomePage />} />
        <Route path="business" element={<Suspense fallback={null}><BusinessPage /></Suspense>} />
        <Route element={<AppShell />}>
          <Route element={<Pages />}>
            <Route path="today" element={<TodayPage />} />
            <Route path="customers" element={<CustomersPage />} />
            <Route path="customers/:companyId" element={<BriefPage />} />
            <Route path="prospects" element={<LeadsPage />} />
            <Route path="segments" element={<SegmentsPage />} />
            <Route path="visits" element={<OldVisits />} />
            <Route path="ask" element={<AskPage />} />
            <Route path="tools" element={<ToolsPage />} />
            <Route path="how" element={<HowPage />} />
            <Route path="enquiry" element={<EnquiryPage />} />
            <Route path="live" element={<LivePage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="data" element={<DataPage />} />
            <Route path="data/orders" element={<OrdersPage />} />
            <Route path="data/accuracy" element={<AccuracyPage />} />
            <Route path="data/people" element={<PeoplePage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="accounts/:companyId" element={<CompanyPage />} />
            <Route path="territory" element={<TerritoryPage />} />
            <Route path="leads" element={<LeadDiscoveryPage />} />
            <Route path="next-need" element={<NextNeedPage />} />
            <Route path="pathfinder" element={<PathfinderPage />} />
            <Route path="trajectory" element={<TrajectoryEntryPage />} />
            <Route path="collect" element={<CollectionPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
