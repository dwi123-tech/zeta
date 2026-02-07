class ZetaHandler {
    async handle(sock, message, text, database) {
        const jid = message.key.remoteJid;
        const sender = message.key.participant || jid;
        const args = text.split(' ').slice(1);
        const command = args[0] || 'help';

        switch (command.toLowerCase()) {
            case 'set':
                await this.setData(sock, jid, args.slice(1), database);
                break;
            case 'get':
                await this.getData(sock, jid, args[1], database);
                break;
            case 'list':
                await this.listData(sock, jid, database);
                break;
            case 'delete':
                await this.deleteData(sock, jid, args[1], database);
                break;
            case 'help':
            default:
                await this.showHelp(sock, jid);
        }
    }

    async setData(sock, jid, args, database) {
        const [key, ...valueParts] = args;
        const value = valueParts.join(' ');

        if (!key || !value) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: !zeta set <key> <value>\nContoh: !zeta set nama "John Doe"'
            });
            return;
        }

        try {
            await database.setZetaData(key, value);
            await sock.sendMessage(jid, { 
                text: `✅ Data berhasil disimpan!\nKey: "${key}"\nValue: "${value}"`
            });
        } catch (error) {
            console.error('Error setting data:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal menyimpan data. Silakan coba lagi.'
            });
        }
    }

    async getData(sock, jid, key, database) {
        if (!key) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: !zeta get <key>\nContoh: !zeta get nama'
            });
            return;
        }

        try {
            const data = await database.getZetaData(key);
            
            if (!data) {
                await sock.sendMessage(jid, { 
                    text: `❌ Data dengan key "${key}" tidak ditemukan.`
                });
                return;
            }

            const updated = new Date(data.updated_at).toLocaleString('id-ID');
            const response = `🔍 *DATA FOUND*\n\n` +
                           `Key: ${data.key}\n` +
                           `Value: ${data.value}\n` +
                           `Last Updated: ${updated}`;
            
            await sock.sendMessage(jid, { text: response });
        } catch (error) {
            console.error('Error getting data:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal mengambil data.'
            });
        }
    }

    async listData(sock, jid, database) {
        try {
            const allData = await database.getAllZetaData();
            
            if (allData.length === 0) {
                await sock.sendMessage(jid, { 
                    text: '📭 Tidak ada data yang tersimpan.'
                });
                return;
            }

            let listText = `📊 *STORED DATA* (${allData.length})\n\n`;
            
            allData.forEach((data, index) => {
                const updated = new Date(data.updated_at).toLocaleDateString('id-ID');
                listText += `${index + 1}. *${data.key}*\n`;
                listText += `   Value: ${data.value ? data.value.substring(0, 50) : '(kosong)'}${data.value && data.value.length > 50 ? '...' : ''}\n`;
                listText += `   Updated: ${updated}\n\n`;
            });

            listText += `\nGunakan !zeta get <key> untuk melihat detail`;
            
            await sock.sendMessage(jid, { text: listText });
        } catch (error) {
            console.error('Error listing data:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal mengambil daftar data.'
            });
        }
    }

    async deleteData(sock, jid, key, database) {
        if (!key) {
            await sock.sendMessage(jid, { 
                text: '❌ Format salah. Gunakan: !zeta delete <key>\nContoh: !zeta delete nama'
            });
            return;
        }

        try {
            const result = await database.run(`DELETE FROM zeta_data WHERE key = ?`, [key]);
            
            if (result.changes > 0) {
                await sock.sendMessage(jid, { 
                    text: `🗑️ Data "${key}" berhasil dihapus.`
                });
            } else {
                await sock.sendMessage(jid, { 
                    text: `❌ Data "${key}" tidak ditemukan.`
                });
            }
        } catch (error) {
            console.error('Error deleting data:', error);
            await sock.sendMessage(jid, { 
                text: '❌ Gagal menghapus data.'
            });
        }
    }

    async showHelp(sock, jid) {
        const helpText = `🔧 *ZETA DATA STORAGE*\n\n` +
                       `Sistem penyimpanan data sederhana dengan key-value.\n\n` +
                       `Command yang tersedia:\n` +
                       `• !zeta set <key> <value> - Simpan data\n` +
                       `• !zeta get <key> - Ambil data\n` +
                       `• !zeta list - Lihat semua data\n` +
                       `• !zeta delete <key> - Hapus data\n\n` +
                       `Contoh:\n` +
                       `!zeta set token "abc123"\n` +
                       `!zeta get token\n` +
                       `!zeta list`;
        
        await sock.sendMessage(jid, { text: helpText });
    }
}

// PERBAIKAN DI SINI: Eksport yang benar
module.exports = new ZetaHandler();