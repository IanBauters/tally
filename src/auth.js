'use strict';
const crypto = require('crypto');
const KEEP = 180 * 864e5; // stay signed in for 180 days after the last visit
const hash = p => { const s = crypto.randomBytes(16); return `${s.toString('hex')}:${crypto.scryptSync(p, s, 32).toString('hex')}`; };
function verify(p, stored) {
  const [s, h] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(p, Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex'));
}
const digest = t => crypto.createHash('sha256').update(t).digest('hex');
function start(db, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE seen < ?').run(Date.now() - KEEP);
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), userId, Date.now());
  return token;
}
function user(db, token) {
  if (!token) return null;
  const s = db.prepare('SELECT s.hash, s.seen, u.id, u.name, u.lang FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=?').get(digest(token));
  if (!s || s.seen < Date.now() - KEEP) return null;
  if (Date.now() - s.seen > 36e5) db.prepare('UPDATE sessions SET seen=? WHERE hash=?').run(Date.now(), s.hash);
  return { id: s.id, name: s.name, lang: s.lang };
}
const end = (db, token) => db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(token || ''));
module.exports = { hash, verify, start, user, end, digest, KEEP };
