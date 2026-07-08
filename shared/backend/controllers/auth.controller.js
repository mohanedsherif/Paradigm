import { getBearerToken, login, logout } from '../services/auth.service.js';

export function postLogin(req, res) {
  const result = login(req.body.email || req.body.username, req.body.password);
  res.status(201).json({ data: result });
}

export function getMe(req, res) {
  res.json({ data: req.safeUser });
}

export function postLogout(req, res) {
  logout(getBearerToken(req), req.user?.id || null);
  res.json({ data: { ok: true } });
}
