class PairingHandler {
    constructor() {
        this.activePairs = new Map();
    }

    generatePairId() {
        return Math.random().toString(36).substring(2, 8).toUpperCase();
    }

    async handle(sock, message, text, database) {
        const jid = message.key.remoteJid;
        const sender = message.key.participant || jid;
        const args = text.split(' ').slice(1);
        const command = args[0] || 'help';

        switch (command.toLowerCase()) {
            case 'start':
                await this.startPairing(sock, jid, sender, database);
                break;
            case 'join':
                await this.joinPairing(sock, jid, sender, args[1], database);
                break;
            case 'status':
                await this.checkStatus(sock, jid, sender, database);
                break;
            case 'list':
                await this.listPairs(sock, jid, sender, database);
                break;
            case 'cancel':
                await this.cancelPairing(sock, jid, sender, database);
                break;
            case 'admin':
                await this.adminCommands(sock, jid, sender, args.slice(1), database);
                break;
            case 'help':
            default:
                await this.showHelp(sock, jid);
        }
    }

    async startPairing(sock, jid, sender, database) {
        // Cek apakah user sudah punya pairing aktif
        const existingPairs = await database.getUserPairs(sender);
        const activePair = existingPairs.find(p => p.status === 'waiting');
        
        if (activePair) {
            await sock.sendMessage(jid, { 
                text: `⚠️ Kamu sudah memiliki pairing aktif!\nPair ID: *${activePair.pair_id}*\nGunakan !pair cancel untuk membatalkan.`
            });
            return;
        }

        const pairId = this.generatePairId();
        
        try {
            await database.createPair(pairId, sender, jid);
            this.activePairs.set(pairId, {
                creator: sender,
                jid: jid,
                createdAt: Date.now()
            });

            const pairMessage = `🤝 *PAIRING DIBUAT*\n\n` +
                              `Pair ID: *${pairId}*\n` +
                              `Creator: @${sender.split('@')[0]}\n` +
                              `Status: Menunggu partner...\n\n` +
                              `Bagikan ID ini ke temanmu:\n` +
                              `\`\`\`!pair join ${pairId}\`\`\`\n\n` +
                              `ID akan expired dalam 24 jam.`;
            
            await sock.sendMessage(jid, { 
                text: pairMessage,
                mentions: [sender]
            });
        } catch (error) {
            console.error('Error creating pair:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal membuat pairing. Silakan coba lagi.'
            });
        }
    }

    async joinPairing(sock, jid, sender, pairId, database) {
        if (!pairId) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: !pair join <pair-id>\nContoh: !pair join ABC123'
            });
            return;
        }

        try {
            const pair = await database.getPair(pairId);
            
            if (!pair) {
                await sock.sendMessage(jid, { 
                    text: '❌ Pair ID tidak ditemukan.'
                });
                return;
            }

            if (pair.status !== 'waiting') {
                await sock.sendMessage(jid, { 
                    text: '❌ Pairing ini sudah selesai atau dibatalkan.'
                });
                return;
            }

            if (pair.user1 === sender) {
                await sock.sendMessage(jid, { 
                    text: '❌ Kamu tidak bisa join pairing milikmu sendiri.'
                });
                return;
            }

            // Update pairing di database
            await database.completePair(pairId, sender);
            
            // Kirim notifikasi ke creator
            const creatorMessage = `✅ *PAIRING COMPLETE*\n\n` +
                                 `@${sender.split('@')[0]} telah join pairing ${pairId}!\n` +
                                 `Pairing berhasil dibuat. 🎉\n\n` +
                                 `Anda sekarang terhubung!`;
            
            await sock.sendMessage(pair.chat_id, { 
                text: creatorMessage,
                mentions: [sender]
            });

            // Kirim konfirmasi ke joiner
            const joinerMessage = `✅ *PAIRING SUCCESS*\n\n` +
                                `Kamu telah join pairing dengan @${pair.user1.split('@')[0]}!\n` +
                                `Pair ID: ${pairId}\n` +
                                `Selamat berkolaborasi! 🤝`;
            
            await sock.sendMessage(jid, { 
                text: joinerMessage,
                mentions: [pair.user1]
            });

            // Hapus dari active pairs
            this.activePairs.delete(pairId);

        } catch (error) {
            console.error('Error joining pair:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal join pairing. Silakan coba lagi.'
            });
        }
    }

    async checkStatus(sock, jid, sender, database) {
        try {
            const pairs = await database.getUserPairs(sender);
            const activePairs = pairs.filter(p => p.status === 'waiting');
            const completedPairs = pairs.filter(p => p.status === 'completed');

            let statusText = `📊 *PAIRING STATUS*\n\n`;
            
            if (activePairs.length > 0) {
                statusText += `⏳ *Active Pairings:*\n`;
                activePairs.forEach(pair => {
                    const timeAgo = Math.floor((Date.now() - new Date(pair.created_at).getTime()) / 3600000);
                    statusText += `• ${pair.pair_id} (${timeAgo} jam lalu)\n`;
                });
                statusText += `\n`;
            }

            if (completedPairs.length > 0) {
                statusText += `✅ *Completed Pairings:* ${completedPairs.length}\n`;
            }

            if (pairs.length === 0) {
                statusText += `📭 Kamu belum memiliki pairing.\nGunakan !pair start untuk membuat pairing baru.`;
            }

            await sock.sendMessage(jid, { text: statusText });
        } catch (error) {
            console.error('Error checking status:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal mengambil status pairing.'
            });
        }
    }

    async listPairs(sock, jid, sender, database) {
        try {
            const activePairs = Array.from(this.activePairs.entries());
            
            if (activePairs.length === 0) {
                await sock.sendMessage(jid, { 
                    text: '📭 Tidak ada pairing aktif saat ini.'
                });
                return;
            }

            let listText = `📋 *ACTIVE PAIRINGS* (${activePairs.length})\n\n`;
            
            activePairs.forEach(([pairId, data], index) => {
                const creator = data.creator.split('@')[0];
                const timeAgo = Math.floor((Date.now() - data.createdAt) / 60000); // menit
                listText += `${index + 1}. *${pairId}*\n`;
                listText += `   👤 Creator: @${creator}\n`;
                listText += `   ⏰ Created: ${timeAgo} menit lalu\n\n`;
            });

            listText += `\nJoin dengan: !pair join <pair-id>`;
            
            await sock.sendMessage(jid, { text: listText });
        } catch (error) {
            console.error('Error listing pairs:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal mengambil daftar pairing.'
            });
        }
    }

    async cancelPairing(sock, jid, sender, database) {
        try {
            const pairs = await database.getUserPairs(sender);
            const activePair = pairs.find(p => p.status === 'waiting');
            
            if (!activePair) {
                await sock.sendMessage(jid, { 
                    text: '❌ Kamu tidak memiliki pairing aktif.'
                });
                return;
            }

            // Update status di database
            await database.run(`UPDATE pairings SET status = 'cancelled' WHERE pair_id = ?`, [activePair.pair_id]);
            
            // Hapus dari active pairs
            this.activePairs.delete(activePair.pair_id);
            
            await sock.sendMessage(jid, { 
                text: `✅ Pairing ${activePair.pair_id} telah dibatalkan.`
            });
        } catch (error) {
            console.error('Error cancelling pair:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal membatalkan pairing.'
            });
        }
    }

    async adminCommands(sock, jid, sender, args, database) {
        // Cek apakah admin (sesuaikan dengan nomor Anda)
        const adminNumbers = ['6287780782223@s.whatsapp.net'];
        
        if (!adminNumbers.includes(sender)) {
            await sock.sendMessage(jid, { 
                text: '❌ Hanya admin yang bisa menggunakan command ini.'
            });
            return;
        }

        const command = args[0] || 'help';
        
        switch (command) {
            case 'cleanup':
                // Hapus pairing yang expired (> 24 jam)
                const result = await database.run(
                    `UPDATE pairings SET status = 'expired' WHERE status = 'waiting' AND created_at < datetime('now', '-1 day')`
                );
                await sock.sendMessage(jid, { 
                    text: `🧹 Cleanup completed: ${result.changes} expired pairings removed.`
                });
                break;
                
            case 'stats':
                const stats = await database.all(`
                    SELECT status, COUNT(*) as count 
                    FROM pairings 
                    GROUP BY status
                `);
                
                let statsText = `📊 *PAIRING STATISTICS*\n\n`;
                stats.forEach(stat => {
                    statsText += `• ${stat.status}: ${stat.count}\n`;
                });
                
                const totalPairs = await database.get(`SELECT COUNT(*) as total FROM pairings`);
                statsText += `\n📈 Total: ${totalPairs.total} pairings`;
                
                await sock.sendMessage(jid, { text: statsText });
                break;
                
            case 'help':
            default:
                const adminHelp = `👑 *ADMIN COMMANDS*\n\n` +
                                `• !pair admin cleanup - Hapus pairing expired\n` +
                                `• !pair admin stats - Lihat statistik pairing\n` +
                                `• !pair admin help - Tampilkan bantuan`;
                await sock.sendMessage(jid, { text: adminHelp });
        }
    }

    async showHelp(sock, jid) {
        const helpText = `🤝 *PAIRING HELP*\n\n` +
                       `Sistem pairing untuk menghubungkan dua user.\n\n` +
                       `Command yang tersedia:\n` +
                       `• !pair start - Buat pairing baru\n` +
                       `• !pair join <id> - Join pairing yang ada\n` +
                       `• !pair status - Cek status pairingmu\n` +
                       `• !pair list - Lihat pairing aktif\n` +
                       `• !pair cancel - Batalkan pairing aktif\n\n` +
                       `Contoh:\n` +
                       `!pair start\n` +
                       `!pair join ABC123\n` +
                       `!pair status`;
        
        await sock.sendMessage(jid, { text: helpText });
    }
}

module.exports = new PairingHandler();