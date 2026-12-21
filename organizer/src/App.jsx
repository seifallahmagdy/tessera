import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider, RequireAuth } from '@tessera/shared/auth.jsx';
import BrandIntro from '@tessera/shared/intro/BrandIntro.jsx';
import { ToastProvider } from '@tessera/shared/ui.jsx';
import { api } from './api.js';
import Layout from './Layout.jsx';
import Account from './pages/Account.jsx';
import AuthPage from './pages/AuthPage.jsx';
import CheckIn from './pages/CheckIn.jsx';
import Dashboard from './pages/Dashboard.jsx';
import EventForm from './pages/EventForm.jsx';
import EventManage from './pages/EventManage.jsx';
import Events from './pages/Events.jsx';
import NotFound from './pages/NotFound.jsx';
import ScanPicker from './pages/ScanPicker.jsx';

const router = createBrowserRouter(
  [
    {
      element: (
        <RequireAuth>
          <Layout />
        </RequireAuth>
      ),
      children: [
        { path: '/', element: <Dashboard /> },
        { path: '/events', element: <Events /> },
        { path: '/events/new', element: <EventForm /> },
        { path: '/events/:id', element: <EventManage /> },
        { path: '/events/:id/edit', element: <EventForm /> },
        { path: '/events/:id/check-in', element: <CheckIn /> },
        { path: '/check-in', element: <ScanPicker /> },
        { path: '/account', element: <Account /> },
        { path: '*', element: <NotFound /> },
      ],
    },
    { path: '/login', element: <AuthPage mode="login" /> },
    { path: '/register', element: <AuthPage mode="register" /> },
  ],
  { basename: import.meta.env.BASE_URL }, // '/organizer/', or '/' when deployed as its own site
);

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider api={api} role="organizer">
        {/* Outside the router so navigation never replays it; remove this line to drop the intro. */}
        <BrandIntro variant="organizer" />
        <RouterProvider router={router} />
      </AuthProvider>
    </ToastProvider>
  );
}
