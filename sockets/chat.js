/**
 * Socket.io — Messagerie temps réel
 * Canaux : support (client ↔ admin) | notifications
 */
const jwt = require('jsonwebtoken');
const pool = require('../config/db');

async function ensureChatTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      room_id VARCHAR(100) NOT NULL,
      sender_id INT NOT NULL,
      sender_nom VARCHAR(200) NOT NULL,
      sender_role VARCHAR(50) NOT NULL,
      message TEXT NOT NULL,
      lu BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_room (room_id),
      INDEX idx_sender (sender_id)
    )
  `);
}
ensureChatTable();

module.exports = (io) => {

  /* ── Middleware auth JWT sur Socket.io ── */
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentification requise'));
    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      next();
    } catch {
      next(new Error('Token invalide'));
    }
  });

  io.on('connection', (socket) => {
    const { id, prenom, nom, role } = socket.user;
    console.log(`[Socket] ${prenom} ${nom} (${role}) connecté — ${socket.id}`);

    /* ── Rejoindre sa room personnelle (notifications) ── */
    socket.join(`user:${id}`);

    /* ── Support chat : client rejoint sa room support ── */
    socket.on('join:support', () => {
      const room = role === 'admin' ? 'support:admin' : `support:${id}`;
      socket.join(room);
      socket.emit('support:joined', { room });
    });

    /* ── Admin rejoint toutes les rooms support actives ── */
    socket.on('join:admin:support', async () => {
      if (role !== 'admin') return;
      // L'admin rejoint la room globale admin
      socket.join('support:admin');
      // Récupérer les rooms actives
      const [rooms] = await pool.query(
        'SELECT DISTINCT room_id FROM chat_messages ORDER BY created_at DESC LIMIT 50'
      );
      socket.emit('support:rooms', rooms.map(r => r.room_id));
    });

    /* ── Envoyer un message ── */
    socket.on('support:send', async ({ room_id, message }) => {
      if (!message?.trim()) return;

      const senderNom = `${prenom} ${nom}`;
      const roomId = room_id || (role === 'admin' ? 'support:general' : `support:${id}`);

      // Sauvegarder en DB
      const [result] = await pool.query(
        'INSERT INTO chat_messages (room_id, sender_id, sender_nom, sender_role, message) VALUES (?, ?, ?, ?, ?)',
        [roomId, id, senderNom, role, message.trim()]
      );

      const msg = {
        id: result.insertId,
        room_id: roomId,
        sender_id: id,
        sender_nom: senderNom,
        sender_role: role,
        message: message.trim(),
        created_at: new Date().toISOString(),
      };

      // Diffuser dans la room
      io.to(roomId).emit('support:message', msg);
      // Notifier l'admin si c'est un client
      if (role !== 'admin') {
        io.to('support:admin').emit('support:message', msg);
        io.to('support:admin').emit('support:new_room', roomId);
      }
      // Notifier le client si c'est l'admin
      if (role === 'admin' && roomId.startsWith('support:')) {
        const clientId = roomId.replace('support:', '');
        if (!isNaN(clientId)) io.to(`user:${clientId}`).emit('support:message', msg);
      }
    });

    /* ── Charger l'historique d'une room ── */
    socket.on('support:history', async ({ room_id }, callback) => {
      try {
        const [rows] = await pool.query(
          'SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC LIMIT 100',
          [room_id]
        );
        if (typeof callback === 'function') callback({ messages: rows });
      } catch (err) {
        if (typeof callback === 'function') callback({ messages: [], error: err.message });
      }
    });

    /* ── Marquer comme lu ── */
    socket.on('support:read', async ({ room_id }) => {
      await pool.query(
        'UPDATE chat_messages SET lu = TRUE WHERE room_id = ? AND sender_id != ?',
        [room_id, id]
      );
    });

    /* ── Notification push ── */
    socket.on('subscribe:notifications', () => {
      socket.join(`notif:${id}`);
    });

    socket.on('disconnect', () => {
      console.log(`[Socket] ${prenom} ${nom} déconnecté`);
    });
  });

  /* API pour envoyer une notification en temps réel (utilisé par les controllers) */
  io.pushNotif = (userId, notif) => {
    io.to(`user:${userId}`).emit('notification:new', notif);
  };
};
