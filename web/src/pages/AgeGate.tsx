import { useState } from 'preact/hooks';
import { Notice } from '../components/Bits';

const KEY = 'lk.age18';
export const ageOk = () => { try { return localStorage.getItem(KEY) === 'yes'; } catch { return false; } };

// 18+ gate on entry. "Yes" is remembered on this device; the server still checks date of birth at sign-up and every order.
export function AgeGate({ onPass }: { onPass: () => void }) {
  const [no, setNo] = useState(false);
  return (
    <main class="gate">
      <div class="logo big">LIQA KABU</div>
      {!no ? (
        <div class="gate-card lk-in">
          <h1 class="serif">Are you 18 or older?</h1>
          <p>LIQA KABU sells alcohol. You must be of legal drinking age to enter. Our rider checks ID at handover.</p>
          <button class="cta lk-cta wide" onClick={() => { try { localStorage.setItem(KEY, 'yes'); } catch { /* ignore */ } onPass(); }}>Yes, I'm 18 or older</button>
          <button class="pill ghost-light wide" onClick={() => setNo(true)}>No</button>
        </div>
      ) : (
        <div class="gate-card lk-in">
          <h1 class="serif">Come back when you're 18</h1>
          <p>Sorry, you can't use LIQA KABU yet.</p>
        </div>
      )}
      <Notice dark />
    </main>
  );
}
