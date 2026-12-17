// App shell: 18+ gate first, then a hash-route switch.
import { useEffect, useState } from 'preact/hooks';
import { authReady, refreshMe } from './api/auth';
import { route, match } from './lib/router';
import { AgeGate, ageOk } from './pages/AgeGate';
import { Home } from './pages/Home';
import { ProductPage } from './pages/Product';
import { CartPage } from './pages/Cart';
import { SignInPage } from './pages/SignIn';
import { CheckoutPage } from './pages/Checkout';
import { StatusPage } from './pages/Status';
import { AccountPage } from './pages/Account';
import { AdminApp } from './admin/Admin';
import { Spinner } from './components/Bits';

export function App() {
  const [adult, setAdult] = useState(ageOk());
  useEffect(() => { refreshMe().catch(() => { /* offline: pages show their own errors */ }); }, []);
  if (!adult) return <AgeGate onPass={() => setAdult(true)} />;

  const path = route.value.path;
  // Pages that need to know who is signed in wait for the first /auth/me answer.
  const needsAuth = path.startsWith('/admin') || ['/checkout', '/account'].includes(path) || path.startsWith('/order/');
  if (needsAuth && !authReady.value) return <div class="center-fill"><Spinner /></div>;

  let m: Record<string, string> | null;
  if (path === '/') return <Home />;
  if ((m = match('/p/:slug', path))) return <ProductPage slug={m.slug} />;
  if (path === '/cart') return <CartPage />;
  if (path === '/signin') return <SignInPage />;
  if (path === '/checkout') return <CheckoutPage />;
  if ((m = match('/order/:id', path))) return <StatusPage id={m.id} />;
  if (path === '/account') return <AccountPage />;
  if (path === '/admin' || path.startsWith('/admin/')) return <AdminApp />;
  return (
    <main class="page center-fill">
      <h1 class="serif">Page not found</h1>
      <a class="pill solid" href="#/">Back to the shop</a>
    </main>
  );
}
