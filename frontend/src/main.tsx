import { StrictMode, Suspense, lazy, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query'
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { Toaster } from 'sonner'
import { Landing, Brand } from './public.js'
import { AuthPage, RolePage } from './auth.js'
import { get, type User } from './lib.js'
import './styles.css'
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 10000 } },
})
const Workspace = lazy(() =>
  import('./workspace.js').then((module) => ({ default: module.Workspace })),
)
const loading = (
  <div className="skeleton loading" aria-label="Loading workspace" />
)
function App() {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => get<User | null>('/auth/me?optional=true'),
  })
  useEffect(() => {
    function expire() {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'session',
      })
      queryClient.setQueryData(['session'], null)
    }
    window.addEventListener('session-expired', expire)
    return () => window.removeEventListener('session-expired', expire)
  }, [])
  const location = useLocation()
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/signup" element={<RolePage />} />
      {[
        '/signup/:role',
        '/login',
        '/admin/login',
        '/forgot-password',
        '/reset-password',
      ].map((path) => (
        <Route
          key={path}
          path={path}
          element={<AuthPage key={location.pathname} user={session.data ?? undefined} />}
        />
      ))}
      <Route
        path="/verify-email"
        element={session.isPending ? loading : session.data
          ? session.data.verified
            ? <Navigate to="/app" replace />
            : <AuthPage key="/verify-email" user={session.data} />
          : <Navigate to="/login" replace />}
      />
      <Route
        path="/admin/dashboard"
        element={session.isPending ? loading : session.data?.role === 'ADMIN'
          ? <Navigate to="/app" replace />
          : <Navigate to="/admin/login" replace />}
      />
      <Route
        path="/app/*"
        element={
          session.isPending ? (
            loading
          ) : session.data ? (
            <Suspense fallback={loading}>
              <Workspace user={session.data} />
            </Suspense>
          ) : (
            <Navigate
              to={
                '/login?next=' +
                encodeURIComponent(location.pathname + location.search)
              }
              replace
            />
          )
        }
      />
      <Route
        path="*"
        element={
          <>
            <header className="public-nav wrap">
              <Brand />
              <Link to="/signup">Back to registration</Link>
            </header>
            <main className="wrap panel policy">
              <h1>
                {location.pathname === '/privacy'
                  ? 'Privacy notice'
                  : location.pathname === '/terms'
                    ? 'Terms of use'
                    : 'Page unavailable'}
              </h1>
              {location.pathname === '/privacy' ? (
                <p>
                  We use your contact information to manage your account and
                  keep your profile private by default. Platform administrators
                  may review documents you submit. You can change your
                  preferences or deactivate your account in Settings.
                </p>
              ) : location.pathname === '/terms' ? (
                <p>
                  Provide accurate information, upload files you have permission
                  to share, and represent an organization only with its
                  authorization. Accounts and documents are subject to
                  administrator review.
                </p>
              ) : (
                <Link to="/">Return home</Link>
              )}
            </main>
          </>
        }
      />
    </Routes>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster richColors position="top-right" />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
