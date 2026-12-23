import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import BotGetDevice from './bot-getdevice.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.join(__dirname, '../database.sqlite');
const db = new sqlite3.Database(dbPath);

class BotFilterODP {
    constructor(bot) {
        this.bot = bot;
        this.botGetDevice = new BotGetDevice();
    }

    // 1. Tampilkan Daftar ODP (Buttons) dengan Pagination
    // query: optional, jika dipanggil dari callback (untuk edit message)
    async handleShowODPList(chatId, page = 1, query = null) {
        const ITEMS_PER_PAGE = 5;

        try {
            if (!query) {
                await this.bot.sendMessage(chatId, '⏳ *Loading ODP List...*', { parse_mode: 'Markdown' });
            }

            // Ambil data ODP dari database
            const allOdps = await this.getODPListFromDB();

            if (allOdps.length === 0) {
                return this.bot.sendMessage(chatId, '❌ *No ODPs found in mapping database.*', { parse_mode: 'Markdown' });
            }

            // Pagination Logic
            const totalOdps = allOdps.length;
            const totalPages = Math.ceil(totalOdps / ITEMS_PER_PAGE);

            // Validate page
            if (page < 1) page = 1;
            if (page > totalPages) page = totalPages;

            const start = (page - 1) * ITEMS_PER_PAGE;
            const end = start + ITEMS_PER_PAGE;
            const odpsToShow = allOdps.slice(start, end);

            // Buat Inline Keyboard (Grid 2 kolom untuk ODP, 1 baris untuk Navigasi)
            const keyboard = [];
            let row = [];

            odpsToShow.forEach((odp, index) => {
                // Tampilkan nama ODP
                row.push({ text: `📦 ${odp.name}`, callback_data: `odp_select_${odp.name}` });

                // Max 2 tombol per baris
                if (row.length === 2 || index === odpsToShow.length - 1) {
                    keyboard.push(row);
                    row = [];
                }
            });

            // Tombol Navigasi Halaman ODP
            const navRow = [];
            if (page > 1) {
                navRow.push({ text: '⬅️ Prev', callback_data: `odp_list_page_${page - 1}` });
            }
            // Indikator Halaman (tombol mati)
            navRow.push({ text: `${page}/${totalPages}`, callback_data: 'noop' });

            if (page < totalPages) {
                navRow.push({ text: 'Next ➡️', callback_data: `odp_list_page_${page + 1}` });
            }
            keyboard.push(navRow);

            const options = {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: keyboard
                }
            };

            const messageText = `🔍 *Select ODP to filter devices*\n\nODP (Optical Distribution Point) is where multiple ONT devices are connected.\n\nChoose an ODP below to view all devices connected to it:\n\n📊 *Total ODPs available: ${totalOdps}*`;

            if (query) {
                // Edit message jika dari callback (navigasi)
                await this.bot.editMessageText(messageText, {
                    chat_id: chatId,
                    message_id: query.message.message_id,
                    ...options
                });
            } else {
                // Send new message jika pertama kali
                await this.bot.sendMessage(chatId, messageText, options);
            }

        } catch (error) {
            console.error('Error showing ODP list:', error);
            this.bot.sendMessage(chatId, '❌ Error loading ODP list.');
        }
    }

    // Helper: Ambil ODP dari DB
    getODPListFromDB() {
        return new Promise((resolve, reject) => {
            db.all("SELECT name FROM mapping_nodes WHERE type = 'odp' ORDER BY name ASC", [], (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    // Create keyboard with detail buttons, pagination, and back
    createDetailKeyboard(pageDevices, odpName, currentPage, totalPages) {
        const buttons = [];

        // Detail buttons for each device
        pageDevices.forEach((device, index) => {
            const globalIndex = (currentPage - 1) * 5 + index + 1; // Assuming ITEMS_PER_PAGE = 5
            const pppoe = device.pppoe || 'N/A';
            const sn = device.SerialNumber || 'N/A';
            const deviceId = device._id || 'N/A';
            const buttonText = `${pppoe} - ${sn}`;
            const callbackData = `detail_${deviceId}`; // Device ID should be URL-safe
            buttons.push([{ text: buttonText, callback_data: callbackData }]);
        });

        // Navigation buttons
        const navRow = [];
        if (currentPage > 1) {
            navRow.push({ text: '⬅️ Prev', callback_data: `odp_page_${odpName}_${currentPage - 1}` });
        }
        navRow.push({ text: `${currentPage}/${totalPages}`, callback_data: 'noop' });
        if (currentPage < totalPages) {
            navRow.push({ text: 'Next ➡️', callback_data: `odp_page_${odpName}_${currentPage + 1}` });
        }
        buttons.push(navRow);

        // Back to ODP List
        const backRow = [];
        backRow.push({ text: '🔙 Back to ODP List', callback_data: 'odp_list_page_1' });
        buttons.push(backRow);

        return {
            reply_markup: {
                inline_keyboard: buttons
            }
        };
    }

    // 2. Handle Callback (Klik ODP, Pagination List ODP, Pagination Hasil)
    async handleCallback(query) {
        const chatId = query.message.chat.id;
        const data = query.data;

        // Callback: Pagination List ODP -> Tampilkan Halaman List ODP X
        if (data.startsWith('odp_list_page_')) {
            const page = parseInt(data.replace('odp_list_page_', ''));
            await this.handleShowODPList(chatId, page, query);
        }
        // Callback: Select ODP -> Tampilkan Halaman 1 Hasil Filter
        else if (data.startsWith('odp_select_')) {
            const odpName = data.replace('odp_select_', '');
            await this.handleShowDevicesByODP(chatId, odpName, 1);
        }
        // Callback: Pagination Hasil Filter -> Tampilkan Halaman X
        else if (data.startsWith('odp_page_')) {
            // Format: odp_page_ODPNAME_PAGE
            const parts = data.replace('odp_page_', '').split('_');
            const page = parseInt(parts.pop()); // Ambil angka terakhir sebagai page
            const odpName = parts.join('_'); // Gabungkan sisanya sebagai nama ODP

            await this.handleShowDevicesByODP(chatId, odpName, page);
        }

        // Hapus loading state di button
        try {
            await this.bot.answerCallbackQuery(query.id);
        } catch (e) { }
    }

    // 3. Tampilkan Device berdasarkan ODP (Logic display mirip All ONT)
    async handleShowDevicesByODP(chatId, odpName, page = 1) {
        const ITEMS_PER_PAGE = 5;

        try {
            // Kirim pesan loading (agar user tau bot bekerja)
            const loadingMsg = await this.bot.sendMessage(chatId, `⏳ *Loading devices for ${odpName}...*`, { parse_mode: 'Markdown' });

            // Fetch semua device
            const devices = await this.botGetDevice.fetchDevices();

            // Filter hanya yang ODP-nya sesuai
            const filteredDevices = devices.filter(d => d.odp === odpName);
            const totalDevices = filteredDevices.length;

            // Hapus pesan loading
            try {
                await this.bot.deleteMessage(chatId, loadingMsg.message_id);
            } catch (e) { }

            if (totalDevices === 0) {
                return this.bot.sendMessage(chatId, `❌ No devices found for ODP: *${odpName}*`, { parse_mode: 'Markdown' });
            }

            // Pagination Logic
            const totalPages = Math.ceil(totalDevices / ITEMS_PER_PAGE);
            const start = (page - 1) * ITEMS_PER_PAGE;
            const end = start + ITEMS_PER_PAGE;
            const devicesToShow = filteredDevices.slice(start, end);

            let message = `📦 *ODP FILTER: ${odpName}*\n`;
            message += `Devices Found: ${totalDevices}\n`;
            message += `Page: ${page}/${totalPages}\n`;
            message += `--------------------------------\n\n`;

            // Format Kartu (Reused from logic BotAllONT)
            devicesToShow.forEach((device, index) => {
                const globalIndex = start + index;
                message += this.formatDeviceCard(device, globalIndex);
                message += `\n`;
            });

            const options = {
                parse_mode: 'Markdown',
                disable_web_page_preview: true,
                ...this.createDetailKeyboard(devicesToShow, odpName, page, totalPages)
            };

            await this.bot.sendMessage(chatId, message, options);

        } catch (error) {
            console.error('Error showing filtered devices:', error);
            this.bot.sendMessage(chatId, '❌ Error fetching filtered devices.');
        }
    }

    // Helper: Format Kartu Device (Sama persis dengan All ONT)
    formatDeviceCard(device, index) {
        // Status icon
        const status = device.isOnline ? '🟢' : '🔴';
        const statusText = device.isOnline ? 'ONLINE' : 'OFFLINE';

        // Helper truncator
        const truncate = (str, len) => {
            if (!str) return 'N/A';
            str = String(str);
            return str.length > len ? str.substring(0, len - 3) + '...' : str;
        };

        // Safely get values
        const sn = device.SerialNumber || 'N/A';
        const productClass = device.productclass || 'N/A';
        const odp = device.odp;
        const odpCoordinates = device.odpCoordinates;
        const rx = device.rxpower ? `${device.rxpower} dBm` : 'N/A';
        const temp = device.temperature ? `${device.temperature}°C` : 'N/A';
        const pppoe = device.pppoe || 'N/A';
        const ssid = device.ssid || 'N/A';
        const activeDevices = device.activedevices || '0';
        const wanBridge = device.wanbridge || 'N/A';
        const lastInform = device.lastInformText || 'Never';

        let card = '';
        card += `${status} *${statusText} - ONT Device #${index + 1}*\n`;
        card += `\`\`\`\n`;
        card += `SN      : ${truncate(sn, 22)}\n`;
        card += `Type    : ${truncate(productClass, 22)}\n`;
        if (odp) {
            card += `ODP     : ${truncate(odp, 22)}\n`;
        }
        card += `RX Power: ${truncate(rx, 22)}\n`;
        card += `Temp    : ${truncate(temp, 22)}\n`;
        card += `PPPoE   : ${truncate(pppoe, 22)}\n`;
        card += `SSID    : ${truncate(ssid, 22)}\n`;
        card += `Devices : ${activeDevices} active\n`;
        card += `Bridge  : ${wanBridge}\n`;
        card += `Last    : ${lastInform}\n`;
        card += `\`\`\`\n`;

        // Add clickable map links outside code block if coordinates available
        if (odpCoordinates && odpCoordinates.latitude && odpCoordinates.longitude) {
            const lat = odpCoordinates.latitude.toFixed(6);
            const lng = odpCoordinates.longitude.toFixed(6);
            card += `\n📍 [View Map ODP](https://maps.google.com/maps?q=${lat},${lng})`;
        }
        if (device.ontCoordinates && device.ontCoordinates.latitude && device.ontCoordinates.longitude) {
            const olat = device.ontCoordinates.latitude.toFixed(6);
            const olng = device.ontCoordinates.longitude.toFixed(6);
            card += `\n📍 [View Map ONT](https://maps.google.com/maps?q=${olat},${olng})`;
        }

        return card;
    }
}

export default BotFilterODP;
