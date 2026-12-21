import { createBrowserRouter, RouterProvider } from 'react-router';
import { AuthProvider, RequireAuth } from '@tessera/shared/auth.jsx';
import { ToastProvider } from '@tessera/shared/ui.jsx';
import { api } from './api.js';
import BrandIntro from '@tessera/shared/intro/BrandIntro.jsx';
import Layout from './Layout.jsx';
import Account from './pages/Account.jsx';
import AuthPage from './pages/AuthPage.jsx';
import Booking from './pages/Booking.jsx';
import Checkout from './pages/Checkout.jsx';
import Discover from './pages/Discover.jsx';
import EventDetail from './pages/EventDetail.jsx';
import NotFound from './pages/NotFound.jsx';
import TicketPass from './pages/TicketPass.jsx';
import Tickets from './pages/Tickets.jsx';

const guard = (page) => <RequireAuth>{page}</RequireAuth>;

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Discover /> },
      { path: '/events/:id', element: <EventDetail /> },
      { path: '/events/:id/checkout', element: guard(<Checkout />) },
      { path: '/bookings/:id', element: guard(<Booking />) },
      { path: '/tickets', element: guard(<Tickets />) },
      { path: '/tickets/:id', element: guard(<TicketPass />) },
      { path: '/account', element: guard(<Account />) },
      { path: '*', element: <NotFound /> },
    ],
  },
  { path: '/login', element: <AuthPage mode="login" /> },
  { path: '/register', element: <AuthPage mode="register" /> },
]);

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider api={api} role="attendee">
        {/* Outside the router so navigation never replays it; remove this line to drop the intro. */}
        <BrandIntro variant="attendee" />
        <RouterProvider router={router} />
      </AuthProvider>
    </ToastProvider>
  );
}
