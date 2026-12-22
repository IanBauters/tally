'use strict';
// For a forgotten password: node src/reset-password.js "Name" "new password"
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const A = require('./auth');
const [name, pass] = process.argv.slice(2);
if (!name || !pass || pass.length < 8) { console.error('Give a name and a new password of 8 characters or more.'); process.exit(1); }
const db = new DatabaseSync(path.join(process.env.DATA_DIR || 'data', 'tally.db'));
db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
const u = db.prepare('SELECT id FROM users WHERE name=?').get(name);
if (!u) { console.error(`No person with the name ${name}.`); process.exit(1); }
db.prepare('UPDATE users SET pass=? WHERE id=?').run(A.hash(pass), u.id);
db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
console.log(`New password set for ${name}.`);
