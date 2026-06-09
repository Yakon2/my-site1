require('dotenv').config();
const express = require('express');
const cors = require('cors');
const sql = require('mssql');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const config = {
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  server: process.env.DB_SERVER || process.env.DB_HOST,
  database: process.env.DB_NAME,
  port: Number(process.env.DB_PORT || 1433),
  options: {
    trustServerCertificate: true,
    enableArithAbort: true,
    encrypt: process.env.DB_ENCRYPT === 'true'
  }
};

let pool;

async function connectDB() {
  try {
    pool = await sql.connect(config);
    console.log('✅ SQL Server подключён!');
  } catch (err) {
    console.error('❌ Ошибка подключения:', err.message);
  }
}

connectDB();

function checkPool(res) {
  if (!pool) {
    res.status(500).json({ error: 'SQL Server ещё не подключён' });
    return false;
  }
  return true;
}

async function createNotification(userId, text) {
  try {
    await pool.request()
      .input('user_id', sql.Int, userId)
      .input('text', sql.NVarChar, text)
      .query(`
        INSERT INTO notifications (user_id, text)
        VALUES (@user_id, @text)
      `);
  } catch (err) {
    console.error('Ошибка уведомления:', err.message);
  }
}

// ─────────────────────────────────────────
// USERS — Регистрация и Вход
// ─────────────────────────────────────────

app.post('/api/register', async (req, res) => {
  if (!checkPool(res)) return;

  const { fullname, email, password } = req.body;

  if (!fullname || !email || !password) {
    return res.status(400).json({ error: 'Заполни все поля' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль минимум 6 символов' });
  }

  try {
    const check = await pool.request()
      .input('email', sql.NVarChar, email)
      .query('SELECT id FROM users WHERE email = @email');

    if (check.recordset.length > 0) {
      return res.status(400).json({ error: 'Email уже занят' });
    }

    const result = await pool.request()
      .input('fullname', sql.NVarChar, fullname)
      .input('email', sql.NVarChar, email)
      .input('password', sql.NVarChar, password)
      .query(`
        INSERT INTO users (fullname, email, password, is_public)
        OUTPUT INSERTED.id, INSERTED.fullname, INSERTED.email, INSERTED.is_public
        VALUES (@fullname, @email, @password, 0)
      `);

    res.json({ success: true, user: result.recordset[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/login', async (req, res) => {
  if (!checkPool(res)) return;

  const { email, password } = req.body;

  try {
    const result = await pool.request()
      .input('email', sql.NVarChar, email)
      .input('password', sql.NVarChar, password)
      .query(`
        SELECT id, fullname, email, is_public
        FROM users
        WHERE email = @email AND password = @password
      `);

    if (result.recordset.length === 0) {
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }

    res.json({ success: true, user: result.recordset[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// ПУБЛИКАЦИЯ профиля
// ─────────────────────────────────────────

app.post('/api/publish', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, is_public } = req.body;

  try {
    await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('is_public', sql.Bit, is_public ? 1 : 0)
      .query('UPDATE users SET is_public = @is_public WHERE id = @user_id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Получить все публичные профили
app.get('/api/people', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const users = await pool.request()
      .query(`
        SELECT u.id, u.fullname, u.email, s.status_text
        FROM users u
        LEFT JOIN statuses s ON s.user_id = u.id
        WHERE u.is_public = 1
        ORDER BY u.fullname
      `);

    const people = [];

    for (const user of users.recordset) {
      const edu = await pool.request()
        .input('userId', sql.Int, user.id)
        .query('SELECT * FROM education WHERE user_id = @userId');

      const skills = await pool.request()
        .input('userId', sql.Int, user.id)
        .query('SELECT * FROM skills WHERE user_id = @userId ORDER BY id DESC');

      const projects = await pool.request()
        .input('userId', sql.Int, user.id)
        .query(`
          SELECT p.*,
          (SELECT COUNT(*) FROM project_likes pl WHERE pl.project_id = p.id) AS likes_count
          FROM projects p
          WHERE p.user_id = @userId
          ORDER BY p.id DESC
        `);

      const achievements = await pool.request()
        .input('userId', sql.Int, user.id)
        .query('SELECT * FROM achievements WHERE user_id = @userId ORDER BY id DESC');

      people.push({
        ...user,
        education: edu.recordset[0] || null,
        skills: skills.recordset,
        projects: projects.recordset,
        achievements: achievements.recordset
      });
    }

    res.json(people);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// EDUCATION
// ─────────────────────────────────────────

app.get('/api/education/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query('SELECT * FROM education WHERE user_id = @userId');

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/education', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, university, faculty, graduation_year } = req.body;

  try {
    const check = await pool.request()
      .input('user_id', sql.Int, user_id)
      .query('SELECT user_id FROM education WHERE user_id = @user_id');

    if (check.recordset.length > 0) {
      await pool.request()
        .input('user_id', sql.Int, user_id)
        .input('university', sql.NVarChar, university || '')
        .input('faculty', sql.NVarChar, faculty || '')
        .input('graduation_year', sql.Int, graduation_year || null)
        .query(`
          UPDATE education
          SET university=@university, faculty=@faculty, graduation_year=@graduation_year
          WHERE user_id=@user_id
        `);
    } else {
      await pool.request()
        .input('user_id', sql.Int, user_id)
        .input('university', sql.NVarChar, university || '')
        .input('faculty', sql.NVarChar, faculty || '')
        .input('graduation_year', sql.Int, graduation_year || null)
        .query(`
          INSERT INTO education (user_id, university, faculty, graduation_year)
          VALUES (@user_id, @university, @faculty, @graduation_year)
        `);
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// SKILLS
// ─────────────────────────────────────────

app.get('/api/skills/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query('SELECT * FROM skills WHERE user_id = @userId ORDER BY id DESC');

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/skills', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, skill_name, level } = req.body;

  if (!skill_name) {
    return res.status(400).json({ error: 'Введи название навыка' });
  }

  try {
    const result = await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('skill_name', sql.NVarChar, skill_name)
      .input('level', sql.NVarChar, level || 'Начинающий')
      .query(`
        INSERT INTO skills (user_id, skill_name, level)
        OUTPUT INSERTED.id
        VALUES (@user_id, @skill_name, @level)
      `);

    res.json({ success: true, id: result.recordset[0].id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/skills/:id', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('DELETE FROM skills WHERE id = @id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// PROJECTS
// ─────────────────────────────────────────

app.get('/api/projects/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query(`
        SELECT p.*,
        (SELECT COUNT(*) FROM project_likes pl WHERE pl.project_id = p.id) AS likes_count
        FROM projects p
        WHERE p.user_id = @userId
        ORDER BY p.id DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, title, description, github_link } = req.body;

  if (!title || !description) {
    return res.status(400).json({ error: 'Введи название и описание' });
  }

  try {
    const result = await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('title', sql.NVarChar, title)
      .input('description', sql.NVarChar, description)
      .input('github_link', sql.NVarChar, github_link || '')
      .query(`
        INSERT INTO projects (user_id, title, description, github_link)
        OUTPUT INSERTED.id
        VALUES (@user_id, @title, @description, @github_link)
      `);

    res.json({ success: true, id: result.recordset[0].id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('DELETE FROM projects WHERE id = @id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects/like', async (req, res) => {
  if (!checkPool(res)) return;

  const { project_id, user_id } = req.body;

  try {
    const check = await pool.request()
      .input('project_id', sql.Int, project_id)
      .input('user_id', sql.Int, user_id)
      .query(`
        SELECT id
        FROM project_likes
        WHERE project_id = @project_id AND user_id = @user_id
      `);

    if (check.recordset.length > 0) {
      await pool.request()
        .input('project_id', sql.Int, project_id)
        .input('user_id', sql.Int, user_id)
        .query(`
          DELETE FROM project_likes
          WHERE project_id = @project_id AND user_id = @user_id
        `);

      return res.json({ success: true, liked: false });
    }

    await pool.request()
      .input('project_id', sql.Int, project_id)
      .input('user_id', sql.Int, user_id)
      .query(`
        INSERT INTO project_likes (project_id, user_id)
        VALUES (@project_id, @user_id)
      `);

    const owner = await pool.request()
      .input('project_id', sql.Int, project_id)
      .query('SELECT user_id, title FROM projects WHERE id = @project_id');

    if (owner.recordset[0] && owner.recordset[0].user_id !== user_id) {
      await createNotification(owner.recordset[0].user_id, `Твой проект «${owner.recordset[0].title}» получил лайк 👍`);
    }

    res.json({ success: true, liked: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// MESSAGES
// ─────────────────────────────────────────

app.post('/api/messages/send', async (req, res) => {
  if (!checkPool(res)) return;

  const { sender_id, receiver_id, message } = req.body;

  if (!sender_id || !receiver_id || !message || !message.trim()) {
    return res.status(400).json({ error: 'Сообщение пустое' });
  }

  try {
    await pool.request()
      .input('sender_id', sql.Int, sender_id)
      .input('receiver_id', sql.Int, receiver_id)
      .input('message', sql.NVarChar, message.trim())
      .query(`
        INSERT INTO messages (sender_id, receiver_id, message)
        VALUES (@sender_id, @receiver_id, @message)
      `);

    const sender = await pool.request()
      .input('sender_id', sql.Int, sender_id)
      .query('SELECT fullname FROM users WHERE id = @sender_id');

    const senderName = sender.recordset[0] ? sender.recordset[0].fullname : 'Пользователь';
    await createNotification(receiver_id, `${senderName} написал тебе сообщение 💬`);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


app.get('/api/conversations/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query(`
        SELECT
          x.other_id,
          u.fullname,
          u.email,
          x.message,
          x.created_at
        FROM (
          SELECT
            CASE
              WHEN m.sender_id = @userId THEN m.receiver_id
              ELSE m.sender_id
            END AS other_id,
            m.message,
            m.created_at,
            m.id,
            ROW_NUMBER() OVER (
              PARTITION BY CASE WHEN m.sender_id = @userId THEN m.receiver_id ELSE m.sender_id END
              ORDER BY m.created_at DESC, m.id DESC
            ) AS rn
          FROM messages m
          WHERE m.sender_id = @userId OR m.receiver_id = @userId
        ) x
        JOIN users u ON u.id = x.other_id
        WHERE x.rn = 1
        ORDER BY x.created_at DESC, x.id DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages/:user1/:user2', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('u1', sql.Int, req.params.user1)
      .input('u2', sql.Int, req.params.user2)
      .query(`
        SELECT *
        FROM messages
        WHERE (sender_id = @u1 AND receiver_id = @u2)
           OR (sender_id = @u2 AND receiver_id = @u1)
        ORDER BY created_at ASC, id ASC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages/conversations/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query(`
        SELECT
          x.other_id,
          u.fullname,
          u.email,
          x.message,
          x.created_at
        FROM (
          SELECT
            CASE
              WHEN m.sender_id = @userId THEN m.receiver_id
              ELSE m.sender_id
            END AS other_id,
            m.message,
            m.created_at,
            m.id,
            ROW_NUMBER() OVER (
              PARTITION BY CASE WHEN m.sender_id = @userId THEN m.receiver_id ELSE m.sender_id END
              ORDER BY m.created_at DESC, m.id DESC
            ) AS rn
          FROM messages m
          WHERE m.sender_id = @userId OR m.receiver_id = @userId
        ) x
        JOIN users u ON u.id = x.other_id
        WHERE x.rn = 1
        ORDER BY x.created_at DESC, x.id DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// FRIENDS
// ─────────────────────────────────────────

app.post('/api/friends/add', async (req, res) => {
  if (!checkPool(res)) return;

  const { sender_id, receiver_id } = req.body;

  if (!sender_id || !receiver_id) {
    return res.status(400).json({ error: 'Не хватает id пользователя' });
  }

  if (Number(sender_id) === Number(receiver_id)) {
    return res.status(400).json({ error: 'Нельзя добавить себя в друзья' });
  }

  try {
    const check = await pool.request()
      .input('sender_id', sql.Int, sender_id)
      .input('receiver_id', sql.Int, receiver_id)
      .query(`
        SELECT id, status
        FROM friends
        WHERE (sender_id = @sender_id AND receiver_id = @receiver_id)
           OR (sender_id = @receiver_id AND receiver_id = @sender_id)
      `);

    if (check.recordset.length > 0) {
      return res.json({ success: true, already_exists: true, status: check.recordset[0].status });
    }

    await pool.request()
      .input('sender_id', sql.Int, sender_id)
      .input('receiver_id', sql.Int, receiver_id)
      .query(`
        INSERT INTO friends (sender_id, receiver_id, status)
        VALUES (@sender_id, @receiver_id, 'pending')
      `);

    await createNotification(receiver_id, 'Тебе отправили заявку в друзья ❤️');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/friends/accept', async (req, res) => {
  if (!checkPool(res)) return;

  const { friendship_id, user_id } = req.body;

  try {
    const result = await pool.request()
      .input('friendship_id', sql.Int, friendship_id)
      .input('user_id', sql.Int, user_id)
      .query(`
        UPDATE friends
        SET status = 'accepted'
        OUTPUT INSERTED.sender_id, INSERTED.receiver_id
        WHERE id = @friendship_id AND receiver_id = @user_id
      `);

    if (result.recordset.length > 0) {
      await createNotification(result.recordset[0].sender_id, 'Твою заявку в друзья приняли ❤️');
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/friends/:id', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('DELETE FROM friends WHERE id = @id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/friends/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('id', sql.Int, req.params.userId)
      .query(`
        SELECT
          f.id,
          f.sender_id,
          f.receiver_id,
          f.status,
          f.created_at,
          CASE WHEN f.sender_id = @id THEN f.receiver_id ELSE f.sender_id END AS friend_id,
          u.fullname,
          u.email,
          CASE WHEN f.sender_id = @id THEN 'outgoing' ELSE 'incoming' END AS direction
        FROM friends f
        JOIN users u ON u.id = CASE WHEN f.sender_id = @id THEN f.receiver_id ELSE f.sender_id END
        WHERE f.sender_id = @id OR f.receiver_id = @id
        ORDER BY f.created_at DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// ACHIEVEMENTS
// ─────────────────────────────────────────

app.get('/api/achievements/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query(`
        SELECT *
        FROM achievements
        WHERE user_id = @userId
        ORDER BY id DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/achievements', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, title, description } = req.body;

  if (!title) {
    return res.status(400).json({ error: 'Введи название достижения' });
  }

  try {
    const result = await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('title', sql.NVarChar, title)
      .input('description', sql.NVarChar, description || '')
      .query(`
        INSERT INTO achievements (user_id, title, description)
        OUTPUT INSERTED.id
        VALUES (@user_id, @title, @description)
      `);

    res.json({ success: true, id: result.recordset[0].id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/achievements/:id', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .query('DELETE FROM achievements WHERE id = @id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// STATUS
// ─────────────────────────────────────────

app.get('/api/status/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query('SELECT * FROM statuses WHERE user_id = @userId');

    res.json(result.recordset[0] || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/status', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id, status_text } = req.body;

  try {
    await pool.request()
      .input('user_id', sql.Int, user_id)
      .input('status_text', sql.NVarChar, status_text || '')
      .query(`
        MERGE statuses AS target
        USING (SELECT @user_id AS user_id, @status_text AS status_text) AS source
        ON target.user_id = source.user_id
        WHEN MATCHED THEN
          UPDATE SET status_text = source.status_text, updated_at = GETDATE()
        WHEN NOT MATCHED THEN
          INSERT (user_id, status_text) VALUES (source.user_id, source.status_text);
      `);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────
// NOTIFICATIONS
// ─────────────────────────────────────────

app.get('/api/notifications/:userId', async (req, res) => {
  if (!checkPool(res)) return;

  try {
    const result = await pool.request()
      .input('userId', sql.Int, req.params.userId)
      .query(`
        SELECT *
        FROM notifications
        WHERE user_id = @userId
        ORDER BY created_at DESC, id DESC
      `);

    res.json(result.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/notifications/read', async (req, res) => {
  if (!checkPool(res)) return;

  const { user_id } = req.body;

  try {
    await pool.request()
      .input('user_id', sql.Int, user_id)
      .query('UPDATE notifications SET is_read = 1 WHERE user_id = @user_id');

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`🚀 Сервер запущен на порту ${port}`);
});
