// Bot handler for "All ONT" feature
import BotGetDevice from './bot-getdevice.js';

class BotAllONT {
    constructor(bot) {
        this.bot = bot;
        this.botGetDevice = new BotGetDevice();
        this.ITEMS_PER_PAGE = 5;
    }

    // Format device card with detailed information
    formatDeviceCard(device, index) {
        const status = device.isOnline ? '🟢' : '🔴';
        const statusText = device.isOnline ? 'ONLINE' : 'OFFLINE';
        const sn = device.SerialNumber || 'N/A';
        const productClass = device.productclass || 'Unknown';
        const odp = device.odp;
        const odpCoordinates = device.odpCoordinates;
        const rx = device.rxpower || 'N/A';
        const pppoe = device.pppoe || 'N/A';
        const ssid = device.ssid || 'N/A';
        const activeDevices = device.activedevices || '0';
        const rawWanBridge = device.wanbridge || 'N/A';
        const lastInform = device.lastInformText || 'Never';
        const temp = device.temperature || 'N/A';

        // Truncate long text
        const truncate = (text, maxLen) => {
            if (!text) return 'N/A';
            return text.length > maxLen ? text.substring(0, maxLen) + '...' : text;
        };

        let card = '';
        card += `${status} *${statusText} - ONT Device #${index + 1}*\n`;
        card += `\`\`\`\n`;
        card += `SN      : ${truncate(sn, 22)}\n`;
        card += `Type    : ${truncate(productClass, 22)}\n`;
        if (odp) {
            card += `ODP     : ${truncate(odp, 22)}\n`;
        }
        card += `RX Power: ${truncate(rx, 22)} dBm\n`;
        card += `Temp    : ${truncate(temp, 22)}\n`;
        card += `PPPoE   : ${truncate(pppoe, 22)}\n`;
        card += `SSID    : ${truncate(ssid, 22)}\n`;
        card += `Devices : ${activeDevices} active\n`;
        card += `Bridge  : ${truncate(rawWanBridge, 22)}\n`;
        card += `Last    : ${truncate(lastInform, 22)}\n`;
        card += `\`\`\``;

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

    // Create keyboard with detail buttons and pagination
    createDetailKeyboard(pageDevices, currentPage, totalPages) {
        const buttons = [];

        // Detail buttons for each device
        pageDevices.forEach((device, index) => {
            const globalIndex = (currentPage - 1) * this.ITEMS_PER_PAGE + index + 1;
            const pppoe = device.pppoe || 'N/A';
            const sn = device.SerialNumber || 'N/A';
            const deviceId = device._id || 'N/A';
            const buttonText = `${pppoe} - ${sn}`;
            const callbackData = `detail_${deviceId}`; // Device ID should be URL-safe
            buttons.push([{ text: buttonText, callback_data: callbackData }]);
        });

        // Navigation buttons
        const navButtons = [];
        if (currentPage > 1) {
            navButtons.push({ text: '⬅️ Back', callback_data: `allont_page_${currentPage - 1}` });
        }
        navButtons.push({ text: `📄 ${currentPage}/${totalPages}`, callback_data: 'noop' });
        if (currentPage < totalPages) {
            navButtons.push({ text: 'Next ➡️', callback_data: `allont_page_${currentPage + 1}` });
        }
        buttons.push(navButtons);

        return {
            reply_markup: {
                inline_keyboard: buttons
            }
        };
    }

    // Handle "All ONT" request with pagination
    async handleAllONT(chatId, page = 1) {
        try {
            await this.bot.sendMessage(chatId, '⏳ Loading ONT devices...');

            const devices = await this.botGetDevice.fetchDevices();

            if (devices.length === 0) {
                await this.bot.sendMessage(chatId, '📱 *All ONT Devices*\n\nNo devices found.', { parse_mode: 'Markdown' });
                return;
            }

            const totalPages = Math.ceil(devices.length / this.ITEMS_PER_PAGE);
            const startIndex = (page - 1) * this.ITEMS_PER_PAGE;
            const endIndex = startIndex + this.ITEMS_PER_PAGE;
            const pageDevices = devices.slice(startIndex, endIndex);

            // Count online/offline
            const onlineCount = devices.filter(d => d.isOnline).length;
            const offlineCount = devices.length - onlineCount;

            // Build message
            let message = `📱 *ALL ONT DEVICES*\n\n`;
            message += `📊 Total: *${devices.length}* devices\n`;
            message += `🟢 Online: *${onlineCount}* | 🔴 Offline: *${offlineCount}*\n`;
            message += `📄 Page *${page}* of *${totalPages}*\n\n`;

            pageDevices.forEach((device, index) => {
                message += this.formatDeviceCard(device, index);
                if (index < pageDevices.length - 1) {
                    message += '\n';
                }
            });

            // Send with detail and pagination keyboard
            await this.bot.sendMessage(
                chatId,
                message,
                {
                    parse_mode: 'Markdown',
                    ...this.createDetailKeyboard(pageDevices, page, totalPages)
                }
            );
        } catch (error) {
            await this.bot.sendMessage(chatId, `❌ Error: ${error.message}`);
        }
    }

    // Handle pagination callback
    async handlePaginationCallback(query) {
        const data = query.data;
        const chatId = query.message.chat.id;

        // Parse callback data
        if (data.startsWith('allont_page_')) {
            const page = parseInt(data.replace('allont_page_', ''));

            // Delete old message - REMOVED based on user request
            // Previous message will stay, new page will be sent as new message

            await this.handleAllONT(chatId, page);
        }

        // Answer callback query to remove loading state
        await this.bot.answerCallbackQuery(query.id);
    }
}

export default BotAllONT;
