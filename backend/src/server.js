require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('./middleware/auth');
const ledger = require('./services/ledger');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } }));

app.get('/api/health', (req, res) => res.json({ ok: true, ledgerMode: ledger.mode }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', authenticate, require('./routes/users'));
app.use('/api/cases', authenticate, require('./routes/cases'));
app.use('/api/evidence', authenticate, require('./routes/evidence'));
app.use('/api', authenticate, require('./routes/system'));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is larger than the upload limit' });
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error. Check the API logs.' });
});

const port = Number(process.env.PORT || 5000);
app.listen(port, () => console.log(`Chain of custody API on :${port} (ledger mode: ${ledger.mode})`));
