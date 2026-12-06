import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { InvitePage } from '../features/login/pages/invite-page';
import { RescuePage } from '../features/login/pages/rescue-page';
import { AuthGate } from './auth-gate';

export function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/invite/*" element={<InvitePage />} />
        <Route path="/rescue/*" element={<RescuePage />} />
        <Route path="*" element={<AuthGate />} />
      </Routes>
    </BrowserRouter>
  );
}
