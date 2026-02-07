class TaskHandler {
    constructor() {
        this.userStates = new Map(); // Untuk menyimpan state interaksi user
    }

    async handle(sock, message, text, database) {
        const jid = message.key.remoteJid;
        const sender = message.key.participant || jid;
        const args = text.split(' ').slice(1);
        const command = args[0] || 'help';
        const userId = sender;

        switch (command.toLowerCase()) {
            case 'add':
                await this.startAddTask(sock, jid, sender, database);
                break;
            case 'list':
                await this.listTasks(sock, jid, sender, database);
                break;
            case 'hapus':
                await this.deleteTask(sock, jid, sender, args[1], database);
                break;
            case 'selesai':
                await this.completeTask(sock, jid, sender, args[1], database);
                break;
            case 'help':
            default:
                await this.showHelp(sock, jid);
        }
    }

    async startAddTask(sock, jid, sender, database) {
        // Mulai interaksi tambah task
        this.userStates.set(sender, {
            step: 'ask_title',
            data: {}
        });

        await sock.sendMessage(jid, {
            text: `📝 *TAMBAH TUGAS BARU*\n\nApa yang ingin kamu tambahkan?\n\nContoh:\n• "Tugas Matematika"\n• "Ulangan Bahasa Inggris"\n• "Proyek Node.js"\n\nJawab dengan judul tugas:`
        });
        
        // Setup message listener untuk interaksi
        this.setupTaskListener(sock, jid, sender, database);
    }

    setupTaskListener(sock, jid, sender, database) {
        // Handler untuk interaksi tambah task
        const listener = async (msg) => {
            const message = msg.messages[0];
            if (!message.message || message.key.remoteJid !== jid || (message.key.participant || message.key.remoteJid) !== sender) {
                return;
            }

            const text = message.message.conversation || message.message.extendedTextMessage?.text || '';
            const state = this.userStates.get(sender);
            
            if (!state || !text) return;

            try {
                switch (state.step) {
                    case 'ask_title':
                        if (text.length < 3) {
                            await sock.sendMessage(jid, {
                                text: '❌ Judul terlalu pendek. Minimal 3 karakter.'
                            });
                            return;
                        }
                        
                        state.data.title = text;
                        state.step = 'ask_description';
                        this.userStates.set(sender, state);
                        
                        await sock.sendMessage(jid, {
                            text: `📄 *Deskripsi Tugas*\n\nTambahkan deskripsi atau detail tugas?\nContoh:\n• "Kerjakan halaman 1-10"\n• "Presentasi kelompok 3"\n• "Buat laporan praktikum"\n\nJika tidak ada, balas "-"`
                        });
                        break;
                        
                    case 'ask_description':
                        state.data.description = text === '-' ? '' : text;
                        state.step = 'ask_deadline';
                        this.userStates.set(sender, state);
                        
                        await sock.sendMessage(jid, {
                            text: `📅 *DEADLINE TUGAS*\n\nKapan deadline tugas ini?\n\nFormat: DD/MM/YYYY HH.MM\nContoh:\n• "15/12/2024 23.59" (deadline malam)\n• "20/12/2024 14.00" (deadline siang)\n• "25/12/2024" (tanpa jam, default 23.59)\n\nTimezone: WITA (UTC+8)`
                        });
                        break;
                        
                    case 'ask_deadline':
                        let deadlineDate;
                        
                        try {
                            // Parse tanggal dengan berbagai format
                            if (text.includes('/')) {
                                const parts = text.split(' ');
                                const datePart = parts[0];
                                const timePart = parts[1] || '23.59';
                                
                                const [day, month, year] = datePart.split('/').map(Number);
                                const [hour, minute] = timePart.split('.').map(Number);
                                
                                // Buat tanggal dengan timezone WITA
                                deadlineDate = new Date(Date.UTC(year, month - 1, day, hour - 8, minute));
                                
                                if (isNaN(deadlineDate.getTime())) {
                                    throw new Error('Invalid date');
                                }
                            } else {
                                // Coba format lain
                                deadlineDate = new Date(text);
                                if (isNaN(deadlineDate.getTime())) {
                                    throw new Error('Invalid date format');
                                }
                            }
                            
                            // Pastikan deadline tidak di masa lalu
                            const now = new Date();
                            if (deadlineDate < now) {
                                await sock.sendMessage(jid, {
                                    text: '❌ Deadline tidak boleh di masa lalu. Coba tanggal yang akan datang.'
                                });
                                return;
                            }
                            
                            state.data.deadline = deadlineDate.toISOString();
                            state.step = 'confirm';
                            this.userStates.set(sender, state);
                            
                            const deadlineStr = deadlineDate.toLocaleString('id-ID', {
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Asia/Makassar'
                            });
                            
                            await sock.sendMessage(jid, {
                                text: `✅ *KONFIRMASI TUGAS*\n\n📝 Judul: ${state.data.title}\n📄 Deskripsi: ${state.data.description || '(tidak ada)'}\n📅 Deadline: ${deadlineStr} WITA\n\nKetik "ya" untuk menyimpan atau "tidak" untuk membatalkan.`
                            });
                            
                        } catch (error) {
                            await sock.sendMessage(jid, {
                                text: '❌ Format tanggal salah. Gunakan format: DD/MM/YYYY HH.MM\nContoh: 15/12/2024 23.59'
                            });
                        }
                        break;
                        
                    case 'confirm':
                        if (text.toLowerCase() === 'ya') {
                            // Simpan ke database
                            const { title, description, deadline } = state.data;
                            await database.addTask(sender, title, description, deadline);
                            
                            const deadlineDate = new Date(deadline);
                            const deadlineStr = deadlineDate.toLocaleString('id-ID', {
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Asia/Makassar'
                            });
                            
                            // Ambil ID task yang baru dibuat
                            const lastTask = await database.get(`SELECT id FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [sender]);
                            
                            const confirmText = `✅ *TUGAS BERHASIL DITAMBAHKAN*\n\n` +
                                              `📝 Judul: ${title}\n` +
                                              `📄 Deskripsi: ${description || '(tidak ada)'}\n` +
                                              `📅 Deadline: ${deadlineStr} WITA\n` +
                                              `🆔 ID Tugas: ${lastTask?.id || '?'}\n\n` +
                                              `✅ Bot akan mengingatkan H-1 sebelum deadline\n` +
                                              `❌ Task akan dihapus otomatis saat deadline`;
                            
                            await sock.sendMessage(jid, { text: confirmText });
                            
                        } else if (text.toLowerCase() === 'tidak') {
                            await sock.sendMessage(jid, { text: '❌ Penambahan tugas dibatalkan.' });
                        } else {
                            await sock.sendMessage(jid, { text: '❌ Ketik "ya" atau "tidak" untuk konfirmasi.' });
                            return;
                        }
                        
                        // Hapus state
                        this.userStates.delete(sender);
                        sock.ev.off('messages.upsert', listener);
                        break;
                }
            } catch (error) {
                console.error('Error in task listener:', error);
                await sock.sendMessage(jid, { text: '❌ Terjadi error. Proses dibatalkan.' });
                this.userStates.delete(sender);
                sock.ev.off('messages.upsert', listener);
            }
        };

        // Setup listener untuk 5 menit
        sock.ev.on('messages.upsert', listener);
        setTimeout(() => {
            if (this.userStates.has(sender)) {
                sock.sendMessage(jid, { text: '⏰ Waktu interaksi habis. Silakan mulai ulang dengan .task add' });
                this.userStates.delete(sender);
                sock.ev.off('messages.upsert', listener);
            }
        }, 5 * 60 * 1000);
    }

    async listTasks(sock, jid, sender, database) {
        try {
            const tasks = await database.getTasks(sender, 'pending');
            
            if (tasks.length === 0) {
                await sock.sendMessage(jid, { 
                    text: '📭 Tidak ada tugas yang aktif.\nGunakan .task add untuk menambah tugas.'
                });
                return;
            }

            let taskList = `📋 *DAFTAR TUGAS AKTIF* (${tasks.length})\n\n`;
            
            tasks.forEach((task, index) => {
                const status = task.status === 'completed' ? '✅' : '⏳';
                const deadline = task.deadline ? new Date(task.deadline) : null;
                
                taskList += `${index + 1}. [${task.id}] ${status} *${task.title}*\n`;
                
                if (task.description) {
                    taskList += `   📝 ${task.description}\n`;
                }
                
                if (deadline) {
                    const deadlineStr = deadline.toLocaleString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: 'Asia/Makassar'
                    });
                    
                    // Hitung hari tersisa
                    const now = new Date();
                    const diffDays = Math.ceil((deadline - now) / (1000 * 60 * 60 * 24));
                    
                    let timeInfo = '';
                    if (diffDays > 1) {
                        timeInfo = ` (${diffDays} hari lagi)`;
                    } else if (diffDays === 1) {
                        timeInfo = ` (BESOK!)`;
                    } else if (diffDays === 0) {
                        timeInfo = ` (HARI INI!)`;
                    } else {
                        timeInfo = ` (TERLEWAT!)`;
                    }
                    
                    taskList += `   📅 ${deadlineStr} WITA${timeInfo}\n`;
                }
                
                taskList += `\n`;
            });

            taskList += `💡 *Perintah:*\n`;
            taskList += `.task selesai <id> - Tandai selesai\n`;
            taskList += `.task hapus <id> - Hapus tugas\n`;
            taskList += `.task add - Tambah tugas baru`;
            
            await sock.sendMessage(jid, { text: taskList });
        } catch (error) {
            console.error('Error listing tasks:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal mengambil daftar tugas.'
            });
        }
    }

    async deleteTask(sock, jid, sender, taskId, database) {
        if (!taskId || isNaN(taskId)) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: .task hapus <id>\nContoh: .task hapus 1'
            });
            return;
        }

        try {
            const result = await database.deleteTask(parseInt(taskId), sender);
            
            if (result.changes > 0) {
                await sock.sendMessage(jid, { 
                    text: `🗑️ Tugas #${taskId} telah dihapus.`
                });
            } else {
                await sock.sendMessage(jid, { 
                    text: `❌ Tugas #${taskId} tidak ditemukan atau bukan milikmu.`
                });
            }
        } catch (error) {
            console.error('Error deleting task:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal menghapus tugas.'
            });
        }
    }

    async completeTask(sock, jid, sender, taskId, database) {
        if (!taskId || isNaN(taskId)) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: .task selesai <id>\nContoh: .task selesai 1'
            });
            return;
        }

        try {
            const result = await database.updateTaskStatus(parseInt(taskId), 'completed');
            
            if (result.changes > 0) {
                await sock.sendMessage(jid, { 
                    text: `✅ Tugas #${taskId} telah diselesaikan! 🎉`
                });
            } else {
                await sock.sendMessage(jid, { 
                    text: `❌ Tugas #${taskId} tidak ditemukan atau sudah selesai.`
                });
            }
        } catch (error) {
            console.error('Error completing task:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal menyelesaikan tugas.'
            });
        }
    }

    async showHelp(sock, jid) {
        const helpText = `📝 *TASK HELP*\n\n` +
                       `Sistem manajemen tugas dengan deadline.\n\n` +
                       `Command yang tersedia:\n` +
                       `.task add - Tambah tugas baru (interaktif)\n` +
                       `.task list - Lihat semua tugas aktif\n` +
                       `.task selesai <id> - Tandai tugas selesai\n` +
                       `.task hapus <id> - Hapus tugas\n` +
                       `.task help - Tampilkan bantuan\n\n` +
                       `Fitur otomatis:\n` +
                       `✅ Reminder H-1 sebelum deadline\n` +
                       `❌ Hapus otomatis saat deadline\n\n` +
                       `Contoh:\n` +
                       `.task add\n` +
                       `.task selesai 1\n` +
                       `.task hapus 3`;
        
        await sock.sendMessage(jid, { text: helpText });
    }
}

module.exports = new TaskHandler();