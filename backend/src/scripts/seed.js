// Creates one demo account per role. Run once: npm run seed
require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../config/db');

const users = [
  ['admin', 'Vijaya mair', 'admin@lab.local', 'admin', 'A-001', 'Digital Forensics Lab'],
  ['investigator', 'Daniel Okafor', 'investigator@lab.local', 'investigator', 'I-114', 'Cyber Crime Unit'],
  ['analyst', 'Mei Lin', 'analyst@lab.local', 'analyst', 'F-207', 'Digital Forensics Lab'],
  ['custodian', 'Tomas Herrera', 'custodian@lab.local', 'custodian', 'C-031', 'Evidence Room'],
  ['auditor', 'Grace Mensah', 'auditor@lab.local', 'auditor', 'L-009', 'Prosecutor\'s Office'],
];

(async () => {
  const hash = await bcrypt.hash('Password@123', 12);
  for (const [username, full_name, email, role, badge, dept] of users) {
    await pool.query(
      `INSERT IGNORE INTO users (username, full_name, email, password_hash, role, badge_number, department)
       VALUES (?, ?, ?, ?, ?, ?, ?)`, [username, full_name, email, hash, role, badge, dept]
    );
  }
  console.log('Seeded users (password for all: Password@123):', users.map((u) => u[0]).join(', '));
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
