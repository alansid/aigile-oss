export async function adminSession(call, joinToken, { username, password = 'pass-word-1' } = {}) {
  const credential = await call(joinToken, '/api/me/password');
  if (credential.status !== 200) throw new Error(`adminSession: password setup unavailable (${credential.status})`);
  const loginName = credential.body.set ? credential.body.username : username || `adm-${Math.random().toString(36).slice(2, 10)}`;
  if (!credential.body.set) {
    const saved = await call(joinToken, '/api/me/password', 'PUT', {
      username: loginName, newPassword: password, newPasswordAgain: password,
    });
    if (saved.status !== 200) throw new Error(`adminSession: password setup failed (${saved.status})`);
  }
  const login = await call(null, '/api/auth/password', 'POST', { username: loginName, password });
  if (login.status !== 200) throw new Error(`adminSession: password login failed (${login.status})`);
  const session = { token: login.body.token, username: loginName, password };
  const verified = await call(session.token, '/api/auth/reauth', 'POST', { password });
  if (verified.status !== 200) throw new Error(`adminSession: reauthentication failed (${verified.status})`);
  return session;
}
