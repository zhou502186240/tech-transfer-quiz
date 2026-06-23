const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const path = require('path');

// ==================== CONFIG ====================
const JWT_SECRET = process.env.JWT_SECRET || 'tech_transfer_quiz_jwt_secret_2024';
const JWT_EXPIRES = '30d';
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db', 'quiz.db');

// ==================== DATABASE ====================
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Create tables
db.exec(`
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

// ==================== MIDDLEWARE ====================
const app = express();
app.use(express.json({ limit: '2mb' }));

// Auth middleware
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

// Register
app.post('/api/auth/register', (req, res) => {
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
  
  // Check if username exists
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    return res.status(409).json({ error: '该用户名已被注册' });
  }
  
  // Create user
  const passwordHash = bcrypt.hashSync(password, 10);
  const result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, passwordHash);
  const userId = result.lastInsertRowid;
  
  // Create empty quiz data
  db.prepare('INSERT INTO quiz_data (user_id, quiz_json) VALUES (?, ?)').run(userId, '{}');
  
  // Generate token
  const token = jwt.sign({ userId, username }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
  
  res.status(201).json({ token, username });
});

// Login
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: '用户名和密码不能为空' });
  }
  
  const user = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username);
  if (!user) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  
  if (!bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  
  const token = jwt.sign({ userId: user.id, username: user.username }, JWT_SECRET, { expiresIn: JWT_EXPIRES });
  
  res.json({ token, username: user.username });
});

// Get current user info
app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json({ username: req.username, userId: req.userId });
});

// ==================== QUIZ DATA ROUTES ====================

// Get quiz data for current user
app.get('/api/quiz/data', authMiddleware, (req, res) => {
  const row = db.prepare('SELECT quiz_json, updated_at FROM quiz_data WHERE user_id = ?').get(req.userId);
  if (!row) {
    return res.json({ quizData: {}, updatedAt: null });
  }
  res.json({ quizData: JSON.parse(row.quiz_json), updatedAt: row.updated_at });
});

// Save quiz data for current user
app.put('/api/quiz/data', authMiddleware, (req, res) => {
  const { quizData } = req.body;
  if (!quizData || typeof quizData !== 'object') {
    return res.status(400).json({ error: '无效的答题数据' });
  }
  
  const json = JSON.stringify(quizData);
  db.prepare('INSERT INTO quiz_data (user_id, quiz_json, updated_at) VALUES (?, ?, datetime(\'now\')) ON CONFLICT(user_id) DO UPDATE SET quiz_json = excluded.quiz_json, updated_at = excluded.updated_at')
    .run(req.userId, json);
  
  res.json({ ok: true, updatedAt: new Date().toISOString() });
});

// ==================== STATIC FILES ====================
app.use(express.static(path.join(__dirname, 'public')));

// SPA fallback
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
  console.log(`📦 数据库: ${DB_PATH}`);
});
