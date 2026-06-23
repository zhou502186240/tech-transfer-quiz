const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const path = require('path');

// ==================== CONFIG ====================
const JWT_SECRET = process.env.JWT_SECRET || 'tech_transfer_quiz_jwt_secret_2024';
const JWT_EXPIRES = '30d';
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL || null;

// ==================== DATABASE (SQLite or PostgreSQL) ====================
let db;

if (DATABASE_URL) {
  // --- PostgreSQL (Render / production) ---
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  // Wrap pg with a simpler interface
  db = {
    _pool: pool,
    prepare: function(sql) {
      return {
        run: (...params) => pool.query(sql.replace(/\?/g, (_, i) => '$' + (i + 1)), params),
        get: async (...params) => {
          const r = await pool.query(sql.replace(/\?/g, (_, i) => '$' + (i + 1)), params);
          return r.rows[0] || null;
        },
        all: async (...params) => {
          const r = await pool.query(sql.replace(/\?/g, (_, i) => '$' + (i + 1)), params);
          return r.rows;
        }
      };
    },
    exec: async (sql) => { await pool.query(sql); },
    pragma: () => {}
  };

  // Initialize PG tables
  (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS quiz_data (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE NOT NULL REFERENCES users(id),
        quiz_json TEXT NOT NULL DEFAULT '{}',
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);
    console.log('📦 数据库: PostgreSQL');
  })();
} else {
  // --- SQLite (local development / Docker) ---
  const Database = require('better-sqlite3');
  const DB_PATH = path.join(__dirname, 'db', 'quiz.db');
  const fs = require('fs');
  fs.mkdirSync(path.join(__dirname, 'db'), { recursive: true });
  
  const sqlite = new Database(DB_PATH);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS quiz_data (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id),
      quiz_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
  
  db = {
    prepare: (sql) => {
      const stmt = sqlite.prepare(sql);
      return {
        run: (...params) => {
          const result = stmt.run(...params);
          return result;
        },
        get: (...params) => stmt.get(...params),
        all: (...params) => stmt.all(...params)
      };
    },
    exec: (sql) => sqlite.exec(sql),
    pragma: (...args) => sqlite.pragma(...args)
  };
  
  console.log(`📦 数据库: SQLite (${DB_PATH})`);
}

// ==================== MIDDLEWARE ====================
const app = express();
app.use(express.json({ limit: '2mb' }));

function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录，请先登录' });
  }
  try {
    const token = header.split(' ')[1];
    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.userId;
    req.username = payload.username;
    next();
  } catch (e) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

// ==================== AUTH ROUTES ====================
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }
  if (username.length < 2 || username.length > 20) {
    return res.status(400).json({ error: '用户名需要2-20个字符' });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: '密码至少需要4个字符' });
  }
  
  try {
    const existing = await db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (existing) {
      return res.status(409).json({ error: '该用户名已被注册' });
    }
    
    const passwordHash = bcrypt.hashSync(password, 10);
    const result = await db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, passwordHash);
    const userId = DATABASE_URL ? result.rows[0].id : result.lastInsertRowid;
    
    await db.prepare('INSERT INTO quiz_data (user_id, quiz_json) VALUES (?, ?)').run(userId, '{}');
    
    const token = jwt.sign({ userId, username }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
    res.status(201).json({ token, username });
  } catch (e) {
    console.error('Register error:', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }
  
  try {
    const user = await db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
    if (!user) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    
    if (!bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }
    
    const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
    res.json({ token, username: user.username });
  } catch (e) {
    console.error('Login error:', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json({ username: req.username, userId: req.userId });
});

// ==================== QUIZ DATA ROUTES ====================
app.get('/api/quiz/data', authMiddleware, async (req, res) => {
  try {
    const row = await db.prepare('SELECT quiz_json, updated_at FROM quiz_data WHERE user_id = ?').get(req.userId);
    if (!row) {
      return res.json({ quizData: {}, updatedAt: null });
    }
    res.json({ quizData: typeof row.quiz_json === 'string' ? JSON.parse(row.quiz_json) : row.quiz_json, updatedAt: row.updated_at });
  } catch (e) {
    console.error('Load data error:', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

app.put('/api/quiz/data', authMiddleware, async (req, res) => {
  const { quizData } = req.body;
  if (!quizData || typeof quizData !== 'object') {
    return res.status(400).json({ error: '无效的答题数据' });
  }
  
  try {
    const json = JSON.stringify(quizData);
    if (DATABASE_URL) {
      await db._pool.query(
        'INSERT INTO quiz_data (user_id, quiz_json, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT(user_id) DO UPDATE SET quiz_json = $2, updated_at = NOW()',
        [req.userId, json]
      );
    } else {
      db.prepare("INSERT INTO quiz_data (user_id, quiz_json, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(user_id) DO UPDATE SET quiz_json = excluded.quiz_json, updated_at = excluded.updated_at")
        .run(req.userId, json);
    }
    res.json({ ok: true, updatedAt: new Date().toISOString() });
  } catch (e) {
    console.error('Save data error:', e);
    res.status(500).json({ error: '服务器错误' });
  }
});

// ==================== STATIC FILES ====================
app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (req, res) => {
  if (!req.path.startsWith('/api/')) {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  } else {
    res.status(404).json({ error: '接口不存在' });
  }
});

// ==================== START ====================
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 题库系统已启动: http://0.0.0.0:${PORT}`);
});
