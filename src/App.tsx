import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { DataProvider } from './context/DataContext';
import Layout from './components/Layout';
import { Loading } from './components/ui';
import Login from './pages/Login';
import ForgotPassword from './pages/ForgotPassword';
import Register from './pages/Register';

const Overview = lazy(() => import('./pages/Overview'));
const Institutions = lazy(() => import('./pages/Institutions'));
const InstitutionDetail = lazy(() => import('./pages/InstitutionDetail'));
const UsersPage = lazy(() => import('./pages/Users'));
const SchoolAdmins = lazy(() => import('./pages/SchoolAdmins'));
const LiveTracking = lazy(() => import('./pages/LiveTracking'));
const Trips = lazy(() => import('./pages/Trips'));
const TripDetail = lazy(() => import('./pages/TripDetail'));
const SosAlerts = lazy(() => import('./pages/SosAlerts'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Reports = lazy(() => import('./pages/Reports'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const NotFound = lazy(() => import('./pages/NotFound'));

function Protected({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const loc = useLocation();
  if (status === 'loading') return <div className="auth"><Loading label="Verifying session…" /></div>;
  if (status !== 'admin') return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <DataProvider>{children}</DataProvider>;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/forgot-password" element={<ForgotPassword />} />
                  <Route path="/register" element={<Register />} />
                  <Route element={<Protected><Layout /></Protected>}>
                    <Route index element={<Overview />} />
                    <Route path="institutions" element={<Institutions />} />
                    <Route path="institutions/:id" element={<InstitutionDetail />} />
                    <Route path="users" element={<UsersPage />} />
                    <Route path="school-admins" element={<SchoolAdmins />} />
                    <Route path="live-tracking" element={<LiveTracking />} />
                    <Route path="trips" element={<Trips />} />
                    <Route path="trips/:id" element={<TripDetail />} />
                    <Route path="sos" element={<SosAlerts />} />
                    <Route path="notifications" element={<Notifications />} />
                    <Route path="reports" element={<Reports />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
