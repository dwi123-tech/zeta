const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

// Import handlers
const zetaHandler = require('./zetaHandler');
const pairingHandler = require('./pairing');
const taskHandler = require('./task');
const database = require('./task.db');

// KONFIGURASI BOT
const BOT_NUMBER = process.env.BOT_NUMBER || '6287780782223@s.whatsapp.net';
const BOT_NAME = process.env.BOT_NAME || 'Bot Sekolah';
const ADMIN_NUMBER = process.env.ADMIN_NUMBER || '6287780782223@s.whatsapp.net';
const TARGET_REMINDERS = process.env.TARGET_REMINDERS 
    ? process.env.TARGET_REMINDERS.split(',').map(t => t.trim())
    : [
    BOT_NUMBER,
    '120363405656067538@g.us',
    '120363420949539597@g.us'
];;

// Jadwal Mapel Statis (WITA)
const JADWAL_MAPEL = {
    senin: [
        { mapel: "Fisika", jam: "08.10 - 09.30" },
        { mapel: "Agama", jam: "09.30 - 11.45" },
        { mapel: "Biologi", jam: "11.45 - 14.20" },
        { mapel: "Mat TL", jam: "14.20 - 15.30" }
    ],
    selasa: [
        { mapel: "PJOK", jam: "05.15 - 06.50" },
        { mapel: "Bahasa Inggris", jam: "08.50 - 11.45" },
        { mapel: "Biologi", jam: "11.45 - 13.05" },
        { mapel: "Kimia", jam: "13.45 - 15.30" }
    ],
    rabu: [
        { mapel: "Bahasa Bali", jam: "07.30 - 08.50" },
        { mapel: "Mat W", jam: "08.50 - 10.10" },
        { mapel: "Bahasa Indonesia", jam: "10.25 - 11.45" },
        { mapel: "PPKN", jam: "11.45 - 13.05" },
        { mapel: "Matematika TL", jam: "13.05 - 15.30" }
    ],
    kamis: [
        { mapel: "Kimia", jam: "07.30 - 08.50" },
        { mapel: "Seni Tari", jam: "08.50 - 10.10" },
        { mapel: "Mat W", jam: "10.10 - 11.45" },
        { mapel: "PKWU", jam: "11.45 - 13.05" },
        { mapel: "BK", jam: "13.45 - 14.20" },
        { mapel: "Bahasa Indonesia", jam: "14.20 - 15.30" }
    ],
    jumat: [
        { mapel: "Sejarah", jam: "07.30 - 08.50" },
        { mapel: "Fisika", jam: "08.50 - 11.15" }
    ],
    sabtu: [],
    minggu: []
};

// Timezone Indonesia Tengah (WITA) - UTC+8
const WITA_TIMEZONE = 8;
let sock = null;
let isConnected = false;
let reminderInterval = null;
let dailyScheduleInterval = null;

// Helper: Get WITA Time
function getWitaTime() {
    const now = new Date();
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const witaTime = new Date(utc + (3600000 * WITA_TIMEZONE));
    return witaTime;
}

// Helper: Format date untuk display
function formatDate(date, includeTime = true) {
    const options = { 
        weekday: 'long',
        year: 'numeric', 
        month: 'long', 
        day: 'numeric',
        timeZone: 'Asia/Makassar'
    };
    
    const dateStr = date.toLocaleDateString('id-ID', options);
    
    if (includeTime) {
        const timeStr = date.toLocaleTimeString('id-ID', { 
            hour: '2-digit', 
            minute: '2-digit',
            timeZone: 'Asia/Makassar'
        });
        return `${dateStr} pukul ${timeStr} WITA`;
    }
    
    return dateStr;
}

// Helper: Get nama hari dalam bahasa Indonesia
function getDayName(date) {
    return date.toLocaleDateString('id-ID', { 
        weekday: 'long',
        timeZone: 'Asia/Makassar'
    }).toLowerCase();
}

// Fungsi untuk generate jadwal harian
function generateDailySchedule() {
    const now = getWitaTime();
    const dayName = getDayName(now);
    const dayNameCapitalized = dayName.charAt(0).toUpperCase() + dayName.slice(1);
    
    const todaySchedule = JADWAL_MAPEL[dayName] || [];
    
    let scheduleText = `📅 *JADWAL PELAJARAN ${dayNameCapitalized.toUpperCase()}*\n`;
    scheduleText += `🗓️ ${formatDate(now, false)}\n`;
    scheduleText += `⏰ ${now.toLocaleTimeString('id-ID', { 
        hour: '2-digit', 
        minute: '2-digit',
        timeZone: 'Asia/Makassar'
    })} WITA\n\n`;
    
    if (todaySchedule.length > 0) {
        todaySchedule.forEach((item, index) => {
            scheduleText += `${index + 1}. *${item.mapel}*\n`;
            scheduleText += `   ⏰ ${item.jam}\n`;
            
            // Cek jika sekarang sedang jam pelajaran
            const [startTime, endTime] = item.jam.split(' - ');
            const currentTime = now.toLocaleTimeString('id-ID', { 
                hour: '2-digit', 
                minute: '2-digit',
                hour12: false,
                timeZone: 'Asia/Makassar'
            }).replace('.', ':');
            
            if (currentTime >= startTime && currentTime <= endTime) {
                scheduleText += `   🟢 *SEDANG BERLANGSUNG*\n`;
            }
            
            scheduleText += '\n';
        });
        
        // Hitung total jam pelajaran
        const totalHours = todaySchedule.reduce((total, item) => {
            const [start, end] = item.jam.split(' - ');
            const startHour = parseInt(start.split('.')[0]);
            const startMinute = parseInt(start.split('.')[1]);
            const endHour = parseInt(end.split('.')[0]);
            const endMinute = parseInt(end.split('.')[1]);
            
            const duration = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
            return total + (duration / 60);
        }, 0);
        
        scheduleText += `📊 Total: ${todaySchedule.length} mapel (${totalHours.toFixed(1)} jam)\n`;
    } else {
        scheduleText += `🎉 *Tidak ada jadwal pelajaran hari ini!*\n`;
        scheduleText += `Saatnya istirahat atau belajar mandiri. 📚`;
    }
    
    // Tambahkan next schedule (besok)
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowName = getDayName(tomorrow);
    const tomorrowSchedule = JADWAL_MAPEL[tomorrowName] || [];
    
    if (tomorrowSchedule.length > 0) {
        scheduleText += `\n\n📅 *JADWAL BESOK (${tomorrowName.charAt(0).toUpperCase() + tomorrowName.slice(1)})*\n`;
        scheduleText += `🗓️ ${formatDate(tomorrow, false)}\n`;
        
        tomorrowSchedule.slice(0, 3).forEach((item, index) => {
            scheduleText += `${index + 1}. ${item.mapel} (${item.jam})\n`;
        });
        
        if (tomorrowSchedule.length > 3) {
            scheduleText += `... dan ${tomorrowSchedule.length - 3} mapel lainnya`;
        }
    }
    
    return scheduleText;
}

// Buat folder database jika belum ada
const dbDir = path.join(__dirname, 'database');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
    console.log('📁 Created database directory');
}

// Simpan info bot ke database
async function saveBotInfo() {
    try {
        await database.setZetaData('bot_number', BOT_NUMBER);
        await database.setZetaData('bot_name', BOT_NAME);
        await database.setZetaData('bot_started', new Date().toISOString());
        await database.setZetaData('timezone', 'WITA (UTC+8)');
        console.log('🤖 Bot info saved to database');
    } catch (error) {
        console.log('⚠️ Could not save bot info:', error.message);
    }
}

// Fungsi untuk mengirim reminder
async function sendReminders() {
    if (!sock || !isConnected) return;
    
    try {
        const now = getWitaTime();
        const currentHour = now.getHours();
        const currentMinute = now.getMinutes();
        
        // Hanya jalankan pada waktu tertentu (contoh: setiap jam tepat)
        if (currentMinute !== 0) return;
        
        console.log(`⏰ Checking reminders at ${currentHour}:${currentMinute.toString().padStart(2, '0')} WITA`);
        
        // Ambil semua tugas yang belum selesai
        const allTasks = await database.all(`
            SELECT t.*, u.username 
            FROM tasks t 
            LEFT JOIN users u ON t.user_id = u.user_id 
            WHERE t.status = 'pending' 
            ORDER BY t.deadline ASC
        `);
        
        for (const task of allTasks) {
            if (!task.deadline) continue;
            
            const deadline = new Date(task.deadline);
            const deadlineHour = deadline.getHours();
            const deadlineMinute = deadline.getMinutes();
            
            // Hitung selisih waktu dalam milidetik
            const timeDiff = deadline.getTime() - now.getTime();
            const hoursDiff = Math.floor(timeDiff / (1000 * 60 * 60));
            
            // LOGIKA 1: REMINDER H-1 (24 jam sebelum deadline)
            if (hoursDiff === 24 && currentHour === deadlineHour && currentMinute === deadlineMinute) {
                // Cek apakah reminder H-1 sudah dikirim
                const alreadySent = await database.checkReminderSent(task.id, 'h-1');
                
                if (!alreadySent) {
                    const reminderText = `⏰ *REMINDER TUGAS H-1*\n\n` +
                                       `📝 *${task.title}*\n` +
                                       `👤: ${task.username || 'Unknown'}\n` +
                                       `📅: ${formatDate(deadline)}\n` +
                                       (task.description ? `📄: ${task.description}\n` : '') +
                                       `\n⏳ Deadline besok pada jam yang sama!\n` +
                                       `🆔 ID: ${task.id}`;
                    
                    await sendToAllTargets(reminderText, 'h-1', task.id);
                    
                    // Tandai sudah dikirim
                    await database.markReminderSent(task.id, 'h-1');
                    console.log(`📨 Sent ONCE H-1 reminder for task ${task.id}`);
                }
            }
            
            // LOGIKA 2: REMINDER H-0 (tepat di hari deadline, 1 jam sebelum)
            const oneHourBefore = new Date(deadline);
            oneHourBefore.setHours(deadlineHour - 1);
            
            if (now.getDate() === deadline.getDate() && 
                now.getHours() === oneHourBefore.getHours() && 
                now.getMinutes() === deadlineMinute) {
                
                // Cek apakah reminder H-0 sudah dikirim
                const alreadySent = await database.checkReminderSent(task.id, 'h-0');
                
                if (!alreadySent) {
                    const reminderText = `🚨 *REMINDER TUGAS HARI INI*\n\n` +
                                       `📝 *${task.title}*\n` +
                                       `👤: ${task.username || 'Unknown'}\n` +
                                       `📅: Deadline ${formatDate(deadline)}\n` +
                                       (task.description ? `📄: ${task.description}\n` : '') +
                                       `\n⚠️ Deadline 1 jam lagi!\n` +
                                       `🆔 ID: ${task.id}`;
                    
                    await sendToAllTargets(reminderText, 'h-0', task.id);
                    
                    // Tandai sudah dikirim
                    await database.markReminderSent(task.id, 'h-0');
                    console.log(`📨 Sent ONCE H-0 reminder for task ${task.id}`);
                }
            }
            
            // LOGIKA 3: AUTO-COMPLETE & HAPUS (setelah melewati deadline)
            if (timeDiff < 0 && Math.abs(hoursDiff) >= 1) {
                // Tandai sebagai selesai
                await database.updateTaskStatus(task.id, 'completed');
                
                // Hapus log reminder untuk task ini
                await database.deleteReminderLogs(task.id);
                
                const completionText = `✅ *TUGAS SELESAI (AUTO)*\n\n` +
                                     `📝 *${task.title}*\n` +
                                     `👤: ${task.username || 'Unknown'}\n` +
                                     `📅: Deadline telah lewat pada ${formatDate(deadline)}\n` +
                                     `\n📌 Task telah ditandai selesai otomatis.\n` +
                                     `🆔 ID: ${task.id}`;
                
                await sendToAllTargets(completionText, 'completed', task.id);
                console.log(`✅ Auto-completed task ${task.id} and cleared reminder logs`);
            }
        }
        
    } catch (error) {
        console.error('❌ Error in sendReminders:', error);
    }
}

// Helper function untuk kirim ke semua target
async function sendToAllTargets(message, type, taskId) {
    for (const target of TARGET_REMINDERS) {
        try {
            await sock.sendMessage(target, { text: message });
            console.log(`📨 Sent ${type} reminder for task ${taskId} to ${target}`);
        } catch (error) {
            console.error(`❌ Failed to send to ${target}:`, error.message);
        }
    }
}

// Fungsi untuk mengirim jadwal harian otomatis
async function sendDailySchedule() {
    if (!sock || !isConnected) return;
    
    try {
        const scheduleText = generateDailySchedule();
        
        // Ambil tugas untuk hari ini
        const now = getWitaTime();
        const todayTasks = await database.all(`
            SELECT * FROM tasks 
            WHERE status = 'pending' 
            AND DATE(deadline) = DATE(?, 'localtime')
            ORDER BY deadline ASC
        `, [now.toISOString()]);
        
        let fullMessage = scheduleText;
        
        if (todayTasks.length > 0) {
            fullMessage += `\n\n📝 *TUGAS DEADLINE HARI INI*\n`;
            todayTasks.forEach((task, index) => {
                const deadline = new Date(task.deadline);
                fullMessage += `\n${index + 1}. *${task.title}*\n`;
                if (task.description) {
                    fullMessage += `   📄: ${task.description}\n`;
                }
                fullMessage += `   ⏰: ${formatDate(deadline)}\n`;
                fullMessage += `   🆔: ${task.id}`;
            });
        }
        
        // Kirim ke semua target
        for (const target of TARGET_REMINDERS) {
            try {
                await sock.sendMessage(target, { text: fullMessage });
                console.log(`📨 Sent daily schedule to ${target}`);
            } catch (error) {
                console.error(`❌ Failed to send schedule to ${target}:`, error.message);
            }
        }
        
    } catch (error) {
        console.error('❌ Error in sendDailySchedule:', error);
    }
}

// Setup interval untuk reminder
function setupIntervals() {
    // Cek reminder setiap menit
    if (reminderInterval) clearInterval(reminderInterval);
    reminderInterval = setInterval(sendReminders, 60 * 1000);
    
    // Cek apakah sudah jam 04:00 WITA untuk kirim jadwal harian
    if (dailyScheduleInterval) clearInterval(dailyScheduleInterval);
    dailyScheduleInterval = setInterval(() => {
        const now = getWitaTime();
        if (now.getHours() === 21 && now.getMinutes() === 17) {
            sendDailySchedule();
        }
    }, 60 * 1000);
    
    console.log('⏰ Reminder intervals setup complete');
}

async function connectToWhatsApp() {
    try {
        // Initialize database
        await database.init();
        await saveBotInfo();
        console.log('✅ Database initialized');
        console.log(`🤖 Bot Name: ${BOT_NAME}`);
        console.log(`📞 Bot Number: ${BOT_NUMBER}`);
        console.log(`⏰ Timezone: WITA (UTC+8)`);
        console.log(`📅 Jadwal: ${Object.keys(JADWAL_MAPEL).length} hari`);
        
        const { state, saveCreds } = await useMultiFileAuthState('./auth_info');
        const { version } = await fetchLatestBaileysVersion();
        
        sock = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false,
            auth: state,
            browser: [BOT_NAME, 'Chrome', '1.0.0']
        });

        // Simpan credentials ketika ada update
        sock.ev.on('creds.update', saveCreds);

        // Handle connection updates
        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;
            
            if (qr) {
                console.log('\n📱 *PAIRING DIBUTUHKAN*');
                console.log('Scan QR Code ini dengan WhatsApp:');
                console.log(`1. Buka WhatsApp di HP\n2. Settings → Linked Devices → Link a Device`);
                console.log('3. Scan QR di bawah ini:\n');
                qrcode.generate(qr, { small: true });
                console.log('\n🔗 Setelah scan pertama, bot akan otomatis connect selanjutnya');
                console.log('💾 Session akan tersimpan di folder auth_info/');
                console.log('⚠️ Jangan share folder auth_info/ ke siapa pun!');
            }
            
            if (connection === 'close') {
                const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
                console.log('🔌 Connection closed, reconnecting:', shouldReconnect);
                
                if (shouldReconnect) {
                    setTimeout(connectToWhatsApp, 5000);
                } else {
                    console.log('🚪 Logged out, please scan QR again');
                    if (fs.existsSync('./auth_info')) {
                        fs.rmSync('./auth_info', { recursive: true });
                    }
                }
            } else if (connection === 'open') {
                console.log('✅ Connected to WhatsApp');
                console.log(`📱 Logged in as: ${sock.user?.id || BOT_NUMBER}`);
                isConnected = true;
                
                // Setup intervals untuk reminder
                setupIntervals();
                
                // Kirim notifikasi bot aktif
                const connInfo = `🤖 *${BOT_NAME} AKTIF*\n\n` +
                               `📱 Nomor: ${BOT_NUMBER.split('@')[0]}\n` +
                               `🟢 Status: Connected ✅\n` +
                               `⏰ Timezone: WITA (UTC+8)\n` +
                               `📅 Jadwal: ${Object.keys(JADWAL_MAPEL).length} hari\n` +
                               `🕒 Waktu: ${formatDate(getWitaTime())}\n\n` +
                               `Gunakan .menu untuk melihat command\n` +
                               `Gunakan .jadwal untuk jadwal hari ini`;
                
                // Kirim ke admin
                try {
                    await sock.sendMessage(ADMIN_NUMBER, { text: connInfo });
                } catch (error) {
                    console.log('⚠️ Could not send startup message to admin');
                }
                
                console.log('🚀 Bot is ready! Use .menu to see commands');
            }
        });

        // Handle incoming messages dengan prefix "."
        sock.ev.on('messages.upsert', async (m) => {
            const message = m.messages[0];
            
            if (!message.message || message.key.remoteJid === 'status@broadcast') return;
            
            const jid = message.key.remoteJid;
            const text = message.message.conversation || 
                        message.message.extendedTextMessage?.text || 
                        message.message.imageMessage?.caption || '';
            const sender = message.key.participant || jid;
            
            // Hanya proses command dengan prefix "."
            if (!text.trim().startsWith('.')) return;
            
            // Update user info
            const userId = sender.split('@')[0];
            await database.updateUser(sender, userId);
            
            // Log pesan
            const now = getWitaTime();
            console.log(`[${now.toLocaleTimeString('id-ID')}] ${sender.split('@')[0]}: ${text}`);
            
            try {
                // Routing command
                if (text.startsWith('.ping')) {
                    await sock.sendMessage(jid, { text: 'Pong! 🏓' });
                }
                else if (text.startsWith('.menu')) {
                    const menu = `🤖 *${BOT_NAME} MENU*\n\n` +
                               `📅 *Jadwal*\n` +
                               `.jadwal - Jadwal pelajaran hari ini\n` +
                               `.jadwal besok - Jadwal besok\n` +
                               `.jadwal <hari> - Jadwal hari tertentu\n` +
                               `.jadwal semua - Semua jadwal\n\n` +
                               `📝 *Manajemen Task*\n` +
                               `.task add - Tambah task baru (interaktif)\n` +
                               `.task list - Lihat semua task\n` +
                               `.task hapus <id> - Hapus task\n` +
                               `.task selesai <id> - Tandai task selesai\n\n` +
                               `🤝 *Pairing (Kalo Mau)*\n` +
                               `.pair start - Mulai pairing\n` +
                               `.pair join <id> - Join pairing\n` +
                               `.pair status - Cek status\n\n` +
                               `ℹ️ *Info & Admin*\n` +
                               `.info - Bot info\n` +
                               `.status - Connection status\n` +
                               `.time - Waktu saat ini (WITA)\n` +
                               `.help - Show help`;
                    await sock.sendMessage(jid, { text: menu });
                }
                else if (text.startsWith('.task')) {
                    await taskHandler.handle(sock, message, text, database);
                }
                else if (text.startsWith('.jadwal')) {
                    await handleJadwalCommand(sock, jid, text);
                }
                else if (text.startsWith('.pair')) {
                    await pairingHandler.handle(sock, message, text, database);
                }
                else if (text.startsWith('.zeta')) {
                    await zetaHandler.handle(sock, message, text, database);
                }
                else if (text.startsWith('.help')) {
                    const helpText = `🆘 *HELP*\n\n` +
                                   `Prefix: . (titik)\n` +
                                   `Contoh: .task add\n\n` +
                                   `Fitur utama:\n` +
                                   `✓ Jadwal pelajaran harian\n` +
                                   `✓ Task management dengan deadline\n` +
                                   `✓ Auto-reminder H-1 & H-0\n` +
                                   `✓ Pairing system\n\n` +
                                   `Auto-reminder akan dikirim ke:\n` +
                                   `${TARGET_REMINDERS.map(t => `• ${t.split('@')[0]}`).join('\n')}`;
                    await sock.sendMessage(jid, { text: helpText });
                }
                else if (text.startsWith('.info')) {
                    const botInfo = `🤖 *${BOT_NAME} INFO*\n\n` +
                                  `📱 Nomor: ${BOT_NUMBER.split('@')[0]}\n` +
                                  `🎯 Tujuan: Bot Jadwal & Task Sekolah\n` +
                                  `⏰ Timezone: WITA (UTC+8)\n` +
                                  `📅 Jadwal: ${Object.keys(JADWAL_MAPEL).length} hari aktif\n` +
                                  `🕒 Waktu: ${formatDate(getWitaTime())}\n` +
                                  `🟢 Status: ${isConnected ? 'Connected ✅' : 'Disconnected ❌'}\n` +
                                  `⏱️ Uptime: ${process.uptime().toFixed(0)}s\n` +
                                  `📊 Tasks: ${(await database.all('SELECT COUNT(*) as count FROM tasks WHERE status = "pending"'))[0]?.count || 0} pending`;
                    await sock.sendMessage(jid, { text: botInfo });
                }
                else if (text.startsWith('.status')) {
                    const statusText = `📊 *CONNECTION STATUS*\n\n` +
                                     `🤖 Bot: ${BOT_NAME}\n` +
                                     `📱 Number: ${BOT_NUMBER.split('@')[0]}\n` +
                                     `🟢 Connection: ${isConnected ? 'Online ✅' : 'Offline ❌'}\n` +
                                     `🕒 Waktu: ${formatDate(getWitaTime())}\n` +
                                     `💾 Session: ${fs.existsSync('./auth_info') ? 'Saved ✅' : 'Not saved ❌'}\n` +
                                     `⏰ Interval: ${reminderInterval ? 'Active ✅' : 'Inactive ❌'}`;
                    await sock.sendMessage(jid, { text: statusText });
                }
                else if (text.startsWith('.reminder test')) {
                    await sendReminders();
                    await sock.sendMessage(jid, { text: '✅ Test reminder telah dikirim ke target.' });
                }
                else if (text.startsWith('.time')) {
                    await sock.sendMessage(jid, { text: `🕒 Waktu saat ini: ${formatDate(getWitaTime())}` });
                }
                else if (text.startsWith('.schedule test')) {
                    await sendDailySchedule();
                    await sock.sendMessage(jid, { text: '✅ Test jadwal harian telah dikirim.' });
                }
            } catch (error) {
                console.error('❌ Error handling message:', error);
                await sock.sendMessage(jid, { 
                    text: '❌ Error processing command. Please try again.' 
                });
            }
        });

        // Handle ketika bot siap
        sock.ev.on('messages.set', (m) => {
            console.log(`📨 Loaded ${m.messages.length} messages from history`);
        });

    } catch (error) {
        console.error('❌ Failed to initialize:', error);
        process.exit(1);
    }
}

// Handler untuk command jadwal
async function handleJadwalCommand(sock, jid, text) {
    const args = text.split(' ').slice(1);
    const command = args[0] || 'today';
    
    const validDays = ['senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu', 'minggu'];
    
    if (command === 'besok') {
        const now = getWitaTime();
        const tomorrow = new Date(now);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const dayName = getDayName(tomorrow);
        
        const schedule = JADWAL_MAPEL[dayName] || [];
        let scheduleText = `📅 *JADWAL BESOK (${dayName.charAt(0).toUpperCase() + dayName.slice(1)})*\n`;
        scheduleText += `🗓️ ${formatDate(tomorrow, false)}\n\n`;
        
        if (schedule.length > 0) {
            schedule.forEach((item, index) => {
                scheduleText += `${index + 1}. *${item.mapel}*\n`;
                scheduleText += `   ⏰ ${item.jam}\n\n`;
            });
        } else {
            scheduleText += `🎉 *Tidak ada jadwal pelajaran besok!*\n`;
        }
        
        await sock.sendMessage(jid, { text: scheduleText });
    }
    else if (command === 'semua' || command === 'all') {
        let allScheduleText = `📚 *SEMUA JADWAL PELAJARAN*\n\n`;
        
        for (const [day, schedule] of Object.entries(JADWAL_MAPEL)) {
            const dayName = day.charAt(0).toUpperCase() + day.slice(1);
            allScheduleText += `*${dayName.toUpperCase()}*\n`;
            
            if (schedule.length > 0) {
                schedule.forEach((item, index) => {
                    allScheduleText += `  ${index + 1}. ${item.mapel} (${item.jam})\n`;
                });
            } else {
                allScheduleText += `  🎉 Libur\n`;
            }
            allScheduleText += '\n';
        }
        
        allScheduleText += `📊 Total: ${Object.values(JADWAL_MAPEL).flat().length} mata pelajaran`;
        await sock.sendMessage(jid, { text: allScheduleText });
    }
    else if (validDays.includes(command.toLowerCase())) {
        const dayName = command.toLowerCase();
        const schedule = JADWAL_MAPEL[dayName] || [];
        const dayNameCapitalized = dayName.charAt(0).toUpperCase() + dayName.slice(1);
        
        let scheduleText = `📅 *JADWAL ${dayNameCapitalized.toUpperCase()}*\n\n`;
        
        if (schedule.length > 0) {
            schedule.forEach((item, index) => {
                scheduleText += `${index + 1}. *${item.mapel}*\n`;
                scheduleText += `   ⏰ ${item.jam}\n\n`;
            });
        } else {
            scheduleText += `🎉 *Tidak ada jadwal pelajaran hari ${dayNameCapitalized}!*\n`;
        }
        
        await sock.sendMessage(jid, { text: scheduleText });
    }
    else {
        // Default: jadwal hari ini
        const scheduleText = generateDailySchedule();
        await sock.sendMessage(jid, { text: scheduleText });
    }
}

// Handle shutdown
process.on('SIGINT', async () => {
    console.log('\n🔴 Shutting down bot...');
    
    // Clear intervals
    if (reminderInterval) clearInterval(reminderInterval);
    if (dailyScheduleInterval) clearInterval(dailyScheduleInterval);
    
    if (sock) {
        try {
            await sock.logout();
        } catch (e) {
            console.log('⚠️ Error during logout:', e.message);
        }
    }
    
    await database.close();
    console.log('👋 Bot stopped');
    process.exit(0);
});

// Start bot
console.log('🚀 Starting WhatsApp Bot Sekolah...');
console.log(`🤖 Bot Name: ${BOT_NAME}`);
console.log(`📞 Bot Number: ${BOT_NUMBER.split('@')[0]}`);
console.log(`⏰ Timezone: WITA (UTC+8)`);
console.log(`📅 Jadwal: ${Object.keys(JADWAL_MAPEL).length} hari aktif`);
connectToWhatsApp();