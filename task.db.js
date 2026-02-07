const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class TaskDatabase {
    constructor() {
        this.dbPath = path.join(__dirname, 'database', 'bot.db');
        this.db = null;
    }

    // 1. INISIALISASI DATABASE
    async init() {
        return new Promise((resolve, reject) => {
            this.db = new sqlite3.Database(this.dbPath, (err) => {
                if (err) {
                    console.error('Error opening database:', err.message);
                    reject(err);
                    return;
                }
                console.log('✅ Connected to SQLite database');
                this.createTables().then(resolve).catch(reject);
            });
        });
    }

    // 2. BUAT TABEL-TABEL
    async createTables() {
        const queries = [
            // TABEL TASKS
            `CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                description TEXT,
                deadline TIMESTAMP,
                status TEXT DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                completed_at TIMESTAMP
            )`,

            // TABEL PAIRINGS
            `CREATE TABLE IF NOT EXISTS pairings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pair_id TEXT UNIQUE NOT NULL,
                user1 TEXT NOT NULL,
                user2 TEXT,
                chat_id TEXT NOT NULL,
                status TEXT DEFAULT 'waiting',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                completed_at TIMESTAMP
            )`,

            // TABEL REMINDER LOGS
            `CREATE TABLE IF NOT EXISTS reminder_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL,
                reminder_type TEXT NOT NULL,
                sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
                UNIQUE(task_id, reminder_type)
            )`,

            // TABEL USERS
            `CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT UNIQUE NOT NULL,
                username TEXT,
                last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`,

            // TABEL ZETA DATA
            `CREATE TABLE IF NOT EXISTS zeta_data (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT UNIQUE NOT NULL,
                value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )`
        ];

        for (const query of queries) {
            await this.run(query);
        }
        console.log('✅ Database tables created/verified');
    }

    // 3. METHOD DASAR DATABASE
    run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function (err) {
                if (err) {
                    console.error('SQL Error:', err.message);
                    console.error('Query:', sql);
                    reject(err);
                } else {
                    resolve({
                        lastID: this.lastID,
                        changes: this.changes
                    });
                }
            });
        });
    }

    get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (err, result) => {
                if (err) {
                    console.error('SQL Error:', err.message);
                    console.error('Query:', sql);
                    reject(err);
                } else {
                    resolve(result);
                }
            });
        });
    }

    all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (err, rows) => {
                if (err) {
                    console.error('SQL Error:', err.message);
                    console.error('Query:', sql);
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async close() {
        return new Promise((resolve, reject) => {
            this.db.close((err) => {
                if (err) {
                    reject(err);
                } else {
                    console.log('Database connection closed');
                    resolve();
                }
            });
        });
    }

    // ==================== METHOD UNTUK TASKS ====================

    async addTask(userId, title, description = '', deadline = null) {
        const sql = `INSERT INTO tasks (user_id, title, description, deadline) VALUES (?, ?, ?, ?)`;
        return this.run(sql, [userId, title, description, deadline]);
    }

    async getTasks(userId, status = null) {
        let sql = `SELECT * FROM tasks WHERE user_id = ?`;
        const params = [userId];

        if (status) {
            sql += ` AND status = ?`;
            params.push(status);
        }

        sql += ` ORDER BY deadline ASC, created_at DESC`;
        return this.all(sql, params);
    }

    async getAllTasks(status = null) {
        let sql = `SELECT t.*, u.username FROM tasks t LEFT JOIN users u ON t.user_id = u.user_id`;
        const params = [];

        if (status) {
            sql += ` WHERE t.status = ?`;
            params.push(status);
        }

        sql += ` ORDER BY t.deadline ASC`;
        return this.all(sql, params);
    }

    async getTasksByDeadline(date) {
        const sql = `SELECT * FROM tasks WHERE DATE(deadline) = DATE(?) AND status = 'pending' ORDER BY deadline ASC`;
        return this.all(sql, [date]);
    }

    async updateTaskStatus(taskId, status) {
        const sql = `UPDATE tasks SET status = ?, completed_at = ? WHERE id = ?`;
        const completedAt = status === 'completed' ? new Date().toISOString() : null;
        return this.run(sql, [status, completedAt, taskId]);
    }

    async deleteTask(taskId, userId) {
        const sql = `DELETE FROM tasks WHERE id = ? AND user_id = ?`;
        return this.run(sql, [taskId, userId]);
    }

    // ==================== METHOD UNTUK REMINDER LOGS ====================

    async checkReminderSent(taskId, reminderType) {
        const sql = `SELECT * FROM reminder_logs WHERE task_id = ? AND reminder_type = ?`;
        const result = await this.get(sql, [taskId, reminderType]);
        return result !== undefined;
    }

    async markReminderSent(taskId, reminderType) {
        const sql = `INSERT INTO reminder_logs (task_id, reminder_type) VALUES (?, ?)`;
        return this.run(sql, [taskId, reminderType]);
    }

    async deleteReminderLogs(taskId) {
        const sql = `DELETE FROM reminder_logs WHERE task_id = ?`;
        return this.run(sql, [taskId]);
    }

    // ==================== METHOD UNTUK PAIRING ====================

    async createPair(pairId, user1, chatId) {
        const sql = `INSERT INTO pairings (pair_id, user1, chat_id) VALUES (?, ?, ?)`;
        return this.run(sql, [pairId, user1, chatId]);
    }

    async completePair(pairId, user2) {
        const sql = `UPDATE pairings SET user2 = ?, status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE pair_id = ?`;
        return this.run(sql, [user2, pairId]);
    }

    async getPair(pairId) {
        const sql = `SELECT * FROM pairings WHERE pair_id = ?`;
        return this.get(sql, [pairId]);
    }

    async getUserPairs(userId) {
        const sql = `SELECT * FROM pairings WHERE user1 = ? OR user2 = ? ORDER BY created_at DESC`;
        return this.all(sql, [userId, userId]);
    }

    // ==================== METHOD UNTUK USERS ====================

    async updateUser(userId, username = null) {
        const existing = await this.get(`SELECT * FROM users WHERE user_id = ?`, [userId]);

        if (existing) {
            const sql = `UPDATE users SET username = ?, last_seen = CURRENT_TIMESTAMP WHERE user_id = ?`;
            return this.run(sql, [username || existing.username, userId]);
        } else {
            const sql = `INSERT INTO users (user_id, username) VALUES (?, ?)`;
            return this.run(sql, [userId, username]);
        }
    }

    // ==================== METHOD UNTUK ZETA DATA ====================

    async setZetaData(key, value) {
        const existing = await this.get(`SELECT * FROM zeta_data WHERE key = ?`, [key]);

        if (existing) {
            const sql = `UPDATE zeta_data SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?`;
            return this.run(sql, [value, key]);
        } else {
            const sql = `INSERT INTO zeta_data (key, value) VALUES (?, ?)`;
            return this.run(sql, [key, value]);
        }
    }

    async getZetaData(key) {
        const sql = `SELECT * FROM zeta_data WHERE key = ?`;
        return this.get(sql, [key]);
    }

    async getAllZetaData() {
        const sql = `SELECT * FROM zeta_data ORDER BY updated_at DESC`;
        return this.all(sql);
    }
}

const database = new TaskDatabase();
module.exports = database;