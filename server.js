require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const dbPath = process.env.SQLITE_PATH || path.join(__dirname, 'database.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

function initDB() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fullname TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS education (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      university TEXT DEFAULT '',
      faculty TEXT DEFAULT '',
      graduation_year INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      skill_name TEXT NOT NULL,
      level TEXT DEFAULT 'Начинающий',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      github_link TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS project_likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(project_id, user_id),
      FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS friends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(sender_id, receiver_id),
      FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS statuses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      status_text TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      text TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}
initDB();
console.log(`✅ SQLite подключён: ${dbPath}`);

function run(sql, params = {}) { return db.prepare(sql).run(params); }
function get(sql, params = {}) { return db.prepare(sql).get(params); }
function all(sql, params = {}) { return db.prepare(sql).all(params); }

function createNotification(userId, text) {
  try {
    run('INSERT INTO notifications (user_id, text) VALUES (@user_id, @text)', { user_id: userId, text });
  } catch (err) {
    console.error('Ошибка уведомления:', err.message);
  }
}

// USERS
app.post('/api/register', (req, res) => {
  const { fullname, email, password } = req.body;
  if (!fullname || !email || !password) return res.status(400).json({ error: 'Заполни все поля' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });
  try {
    if (get('SELECT id FROM users WHERE email = @email', { email })) return res.status(400).json({ error: 'Email уже занят' });
    const info = run('INSERT INTO users (fullname, email, password, is_public) VALUES (@fullname, @email, @password, 0)', { fullname, email, password });
    const user = get('SELECT id, fullname, email, is_public FROM users WHERE id = ?', [info.lastInsertRowid]);
    res.json({ success: true, user });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  try {
    const user = get('SELECT id, fullname, email, is_public FROM users WHERE email = @email AND password = @password', { email, password });
    if (!user) return res.status(401).json({ error: 'Неверный логин или пароль' });
    res.json({ success: true, user });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/publish', (req, res) => {
  const { user_id, is_public } = req.body;
  try {
    run('UPDATE users SET is_public = @is_public WHERE id = @user_id', { user_id, is_public: is_public ? 1 : 0 });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/people', (req, res) => {
  try {
    const users = all(`SELECT u.id, u.fullname, u.email, s.status_text FROM users u LEFT JOIN statuses s ON s.user_id = u.id WHERE u.is_public = 1 ORDER BY u.fullname`);
    const people = users.map(user => ({
      ...user,
      education: get('SELECT * FROM education WHERE user_id = ?', [user.id]) || null,
      skills: all('SELECT * FROM skills WHERE user_id = ? ORDER BY id DESC', [user.id]),
      projects: all(`SELECT p.*, (SELECT COUNT(*) FROM project_likes pl WHERE pl.project_id = p.id) AS likes_count FROM projects p WHERE p.user_id = ? ORDER BY p.id DESC`, [user.id]),
      achievements: all('SELECT * FROM achievements WHERE user_id = ? ORDER BY id DESC', [user.id])
    }));
    res.json(people);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// EDUCATION
app.get('/api/education/:userId', (req, res) => {
  try { res.json(all('SELECT * FROM education WHERE user_id = ?', [req.params.userId])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/education', (req, res) => {
  const { user_id, university, faculty, graduation_year } = req.body;
  try {
    run(`INSERT INTO education (user_id, university, faculty, graduation_year)
         VALUES (@user_id, @university, @faculty, @graduation_year)
         ON CONFLICT(user_id) DO UPDATE SET university=excluded.university, faculty=excluded.faculty, graduation_year=excluded.graduation_year`,
      { user_id, university: university || '', faculty: faculty || '', graduation_year: graduation_year || null });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// SKILLS
app.get('/api/skills/:userId', (req, res) => {
  try { res.json(all('SELECT * FROM skills WHERE user_id = ? ORDER BY id DESC', [req.params.userId])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/skills', (req, res) => {
  const { user_id, skill_name, level } = req.body;
  if (!skill_name) return res.status(400).json({ error: 'Введи название навыка' });
  try {
    const info = run('INSERT INTO skills (user_id, skill_name, level) VALUES (@user_id, @skill_name, @level)', { user_id, skill_name, level: level || 'Начинающий' });
    res.json({ success: true, id: info.lastInsertRowid });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/skills/:id', (req, res) => {
  try { run('DELETE FROM skills WHERE id = ?', [req.params.id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// PROJECTS
app.get('/api/projects/:userId', (req, res) => {
  try { res.json(all(`SELECT p.*, (SELECT COUNT(*) FROM project_likes pl WHERE pl.project_id = p.id) AS likes_count FROM projects p WHERE p.user_id = ? ORDER BY p.id DESC`, [req.params.userId])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/projects', (req, res) => {
  const { user_id, title, description, github_link } = req.body;
  if (!title || !description) return res.status(400).json({ error: 'Введи название и описание' });
  try {
    const info = run('INSERT INTO projects (user_id, title, description, github_link) VALUES (@user_id, @title, @description, @github_link)', { user_id, title, description, github_link: github_link || '' });
    res.json({ success: true, id: info.lastInsertRowid });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/projects/:id', (req, res) => {
  try { run('DELETE FROM projects WHERE id = ?', [req.params.id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/projects/like', (req, res) => {
  const { project_id, user_id } = req.body;
  try {
    const existing = get('SELECT id FROM project_likes WHERE project_id = @project_id AND user_id = @user_id', { project_id, user_id });
    if (existing) {
      run('DELETE FROM project_likes WHERE project_id = @project_id AND user_id = @user_id', { project_id, user_id });
      return res.json({ success: true, liked: false });
    }
    run('INSERT INTO project_likes (project_id, user_id) VALUES (@project_id, @user_id)', { project_id, user_id });
    const owner = get('SELECT user_id, title FROM projects WHERE id = ?', [project_id]);
    if (owner && Number(owner.user_id) !== Number(user_id)) createNotification(owner.user_id, `Твой проект «${owner.title}» получил лайк 👍`);
    res.json({ success: true, liked: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// MESSAGES
app.post('/api/messages/send', (req, res) => {
  const { sender_id, receiver_id, message } = req.body;
  if (!sender_id || !receiver_id || !message || !message.trim()) return res.status(400).json({ error: 'Сообщение пустое' });
  try {
    run('INSERT INTO messages (sender_id, receiver_id, message) VALUES (@sender_id, @receiver_id, @message)', { sender_id, receiver_id, message: message.trim() });
    const sender = get('SELECT fullname FROM users WHERE id = ?', [sender_id]);
    createNotification(receiver_id, `${sender ? sender.fullname : 'Пользователь'} написал тебе сообщение 💬`);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

function conversations(userId) {
  return all(`
    SELECT x.other_id, u.fullname, u.email, x.message, x.created_at
    FROM (
      SELECT CASE WHEN m.sender_id = @userId THEN m.receiver_id ELSE m.sender_id END AS other_id,
             m.message, m.created_at, m.id,
             ROW_NUMBER() OVER (PARTITION BY CASE WHEN m.sender_id = @userId THEN m.receiver_id ELSE m.sender_id END ORDER BY m.created_at DESC, m.id DESC) AS rn
      FROM messages m
      WHERE m.sender_id = @userId OR m.receiver_id = @userId
    ) x
    JOIN users u ON u.id = x.other_id
    WHERE x.rn = 1
    ORDER BY x.created_at DESC, x.id DESC`, { userId });
}

app.get('/api/conversations/:userId', (req, res) => {
  try { res.json(conversations(req.params.userId)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/messages/:user1/:user2', (req, res) => {
  try {
    res.json(all(`SELECT * FROM messages WHERE (sender_id = @u1 AND receiver_id = @u2) OR (sender_id = @u2 AND receiver_id = @u1) ORDER BY created_at ASC, id ASC`, { u1: req.params.user1, u2: req.params.user2 }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/messages/conversations/:userId', (req, res) => {
  try { res.json(conversations(req.params.userId)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// FRIENDS
app.post('/api/friends/add', (req, res) => {
  const { sender_id, receiver_id } = req.body;
  if (!sender_id || !receiver_id) return res.status(400).json({ error: 'Не хватает id пользователя' });
  if (Number(sender_id) === Number(receiver_id)) return res.status(400).json({ error: 'Нельзя добавить себя в друзья' });
  try {
    const existing = get(`SELECT id, status FROM friends WHERE (sender_id = @sender_id AND receiver_id = @receiver_id) OR (sender_id = @receiver_id AND receiver_id = @sender_id)`, { sender_id, receiver_id });
    if (existing) return res.json({ success: true, already_exists: true, status: existing.status });
    run(`INSERT INTO friends (sender_id, receiver_id, status) VALUES (@sender_id, @receiver_id, 'pending')`, { sender_id, receiver_id });
    createNotification(receiver_id, 'Тебе отправили заявку в друзья ❤️');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/friends/accept', (req, res) => {
  const { friendship_id, user_id } = req.body;
  try {
    const fr = get('SELECT sender_id, receiver_id FROM friends WHERE id = @friendship_id AND receiver_id = @user_id', { friendship_id, user_id });
    run(`UPDATE friends SET status = 'accepted' WHERE id = @friendship_id AND receiver_id = @user_id`, { friendship_id, user_id });
    if (fr) createNotification(fr.sender_id, 'Твою заявку в друзья приняли ❤️');
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/friends/:id', (req, res) => {
  try { run('DELETE FROM friends WHERE id = ?', [req.params.id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/friends/:userId', (req, res) => {
  try {
    res.json(all(`
      SELECT f.id, f.sender_id, f.receiver_id, f.status, f.created_at,
             CASE WHEN f.sender_id = @id THEN f.receiver_id ELSE f.sender_id END AS friend_id,
             u.fullname, u.email,
             CASE WHEN f.sender_id = @id THEN 'outgoing' ELSE 'incoming' END AS direction
      FROM friends f
      JOIN users u ON u.id = CASE WHEN f.sender_id = @id THEN f.receiver_id ELSE f.sender_id END
      WHERE f.sender_id = @id OR f.receiver_id = @id
      ORDER BY f.created_at DESC`, { id: req.params.userId }));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ACHIEVEMENTS
app.get('/api/achievements/:userId', (req, res) => {
  try { res.json(all('SELECT * FROM achievements WHERE user_id = ? ORDER BY id DESC', [req.params.userId])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/achievements', (req, res) => {
  const { user_id, title, description } = req.body;
  if (!title) return res.status(400).json({ error: 'Введи название достижения' });
  try {
    const info = run('INSERT INTO achievements (user_id, title, description) VALUES (@user_id, @title, @description)', { user_id, title, description: description || '' });
    res.json({ success: true, id: info.lastInsertRowid });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/achievements/:id', (req, res) => {
  try { run('DELETE FROM achievements WHERE id = ?', [req.params.id]); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

// STATUS
app.get('/api/status/:userId', (req, res) => {
  try { res.json(get('SELECT * FROM statuses WHERE user_id = ?', [req.params.userId]) || null); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/status', (req, res) => {
  const { user_id, status_text } = req.body;
  try {
    run(`INSERT INTO statuses (user_id, status_text, updated_at)
         VALUES (@user_id, @status_text, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET status_text=excluded.status_text, updated_at=CURRENT_TIMESTAMP`,
      { user_id, status_text: status_text || '' });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// NOTIFICATIONS
app.get('/api/notifications/:userId', (req, res) => {
  try { res.json(all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC', [req.params.userId])); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/notifications/read', (req, res) => {
  const { user_id } = req.body;
  try { run('UPDATE notifications SET is_read = 1 WHERE user_id = @user_id', { user_id }); res.json({ success: true }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`🚀 Сервер запущен на порту ${port}`));
