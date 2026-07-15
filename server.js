const express      = require('express');
const cors         = require('cors');
const helmet       = require('helmet');
const path         = require('path');
const http         = require('http');
const cookieParser = require('cookie-parser');
const { Server: SocketIO } = require('socket.io');
const rateLimit = require('express-rate-limit');
require('dotenv').config();
const { startCronRappels }   = require('./jobs/paiementRappels');
const { startCronNettoyage } = require('./jobs/nettoyageInactifs');
const { csrfTokenHandler, csrfProtect } = require('./middleware/csrf');

const app    = express();
const server = http.createServer(app);

/* ── Socket.io ── */
const io = new SocketIO(server, {
  cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true },
});
require('./sockets/chat')(io);

/* ── Sécurité ── */
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // pour /uploads
}));
app.use(cors({
  origin: process.env.CLIENT_URL || 'http://localhost:5173',
  credentials: true,
}));

/* Rate limiting global */
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 min
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Trop de requêtes, réessayez dans 15 minutes.' },
});
app.use(globalLimiter);

/* Rate limiting strict sur auth */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { message: 'Trop de tentatives de connexion. Réessayez dans 15 minutes.' },
});

app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

/* Protection CSRF sur toutes les mutations */
app.use(csrfProtect);

/* ── Routes ── */
app.get('/api/csrf-token', csrfTokenHandler);
app.use('/api/auth/login',    authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth',          require('./routes/auth'));
app.use('/api/logements',     require('./routes/logements'));
app.use('/api/commandes',     require('./routes/commandes'));
app.use('/api/paiements',     require('./routes/paiements'));
app.use('/api/paiements-mobile', require('./routes/mobilePaiements'));
app.use('/api/admin',         require('./routes/admin'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/notaire',       require('./routes/notaire'));
app.use('/api/contact',       require('./routes/contact'));
app.use('/api/rdv',           require('./routes/rdv'));
app.use('/api/messages',      require('./routes/messages'));
app.use('/api/admin/fraud',   require('./routes/antifraude'));
app.use('/api/otp',           require('./routes/otp'));
app.use('/api/kyc',           require('./routes/kyc'));
app.use('/api/constructeur',  require('./routes/constructeur'));
app.use('/api/faq',           require('./routes/faq'));

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', uptime: process.uptime(), message: 'Péniel Immobilier API running' });
});

/* ── Erreurs non capturées ── */
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({ message: err.message || 'Erreur serveur.' });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Péniel Immobilier API démarrée sur le port ${PORT}`);
  startCronRappels();
  startCronNettoyage();
});

module.exports = { io };
