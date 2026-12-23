// Bot handler for "Search ONT" feature
import BotGetDevice from './bot-getdevice.js';
import BotAllONT from './bot-allont.js';

class BotSearchOnt {
    constructor(bot, server) {
        this.bot = bot;
        this.server = server;
        this.botGetDevice = new BotGetDevice();
        this.botAllONT = new BotAllONT(bot);
        this.ITEMS_PER_PAGE = 5;
    }

    // Handle search request
    async handleSearchOnt(chatId, query, searchType) {
        try {
            // Validate query length
            if (!query || query.length < 3) {
                await this.bot.sendMessage(chatId, '❌ *Search Error*\n\nQuery must be at least 3 characters long.', { parse_mode: 'Markdown' });
                return;
            }

            await this.bot.sendMessage(chatId, `🔍 Searching for "${query}" in ${searchType.toUpperCase()}...`);

            const devices = await this.botGetDevice.fetchDevices();

            // Search based on type
            let results;
            const searchQuery = query.toLowerCase();
            if (searchType === 'pppoe') {
                results = devices.filter(device => {
                    const pppoe = (device.pppoe || '').toLowerCase();
                    return pppoe.includes(searchQuery);
                });
            } else if (searchType === 'sn') {
                results = devices.filter(device => {
                    const sn = (device.SerialNumber || '').toLowerCase();
                    return sn.includes(searchQuery);
                });
            } else {
                // Fallback to both
                results = devices.filter(device => {
                    const sn = (device.SerialNumber || '').toLowerCase();
                    const pppoe = (device.pppoe || '').toLowerCase();
                    return sn.includes(searchQuery) || pppoe.includes(searchQuery);
                });
            }

            if (results.length === 0) {
                await this.bot.sendMessage(chatId, `❌ *No results found*\n\nNo devices match "${query}" in ${searchType.toUpperCase()}.`, { parse_mode: 'Markdown' });
                return;
            }

            // Store results for pagination
            if (this.server.searchResults) {
                this.server.searchResults.set(chatId, { results, searchType, query, timestamp: Date.now() });
            }

            // Display results
            await this.displaySearchResults(chatId, 1);

        } catch (error) {
            console.error('Error in search:', error);
            await this.bot.sendMessage(chatId, `❌ Error: ${error.message}`);
        }
    }

    // Display search results with pagination
    async displaySearchResults(chatId, page = 1) {
        const data = this.server.searchResults.get(chatId);
        if (!data) {
            await this.bot.sendMessage(chatId, '❌ Search data not found. Please search again.');
            return;
        }

        const { results, searchType, query } = data;

        const totalPages = Math.ceil(results.length / this.ITEMS_PER_PAGE);
        const startIndex = (page - 1) * this.ITEMS_PER_PAGE;
        const endIndex = startIndex + this.ITEMS_PER_PAGE;
        const pageDevices = results.slice(startIndex, endIndex);

        let message = `🔍 *SEARCH RESULTS*\n\n`;
        message += `Type: *${searchType.toUpperCase()}*\n`;
        message += `Query: *${query}*\n`;
        message += `Found: *${results.length}* device${results.length !== 1 ? 's' : ''}\n`;
        message += `📄 Page *${page}* of *${totalPages}*\n\n`;

        // Display device cards
        pageDevices.forEach((device, index) => {
            message += this.botAllONT.formatDeviceCard(device, startIndex + index);
            message += '\n';
        });

        // Create keyboard with detail buttons and pagination
        const buttons = [];

        // Detail buttons for each device
        pageDevices.forEach((device, index) => {
            const pppoe = device.pppoe || 'N/A';
            const sn = device.SerialNumber || 'N/A';
            const deviceId = device._id || 'N/A';
            const buttonText = `${pppoe} - ${sn}`;
            const callbackData = `detail_${deviceId}`; // Device ID should be URL-safe
            buttons.push([{ text: buttonText, callback_data: callbackData }]);
        });

        // Navigation buttons
        const navButtons = [];
        if (page > 1) {
            navButtons.push({ text: '⬅️ Back', callback_data: `search_page_${page - 1}` });
        }
        navButtons.push({ text: `📄 ${page}/${totalPages}`, callback_data: 'noop' });
        if (page < totalPages) {
            navButtons.push({ text: 'Next ➡️', callback_data: `search_page_${page + 1}` });
        }
        buttons.push(navButtons);

        // Back to main menu button
        buttons.push([{ text: '🔙 Back to Main Menu', callback_data: 'back_to_main' }]);

        const options = {
            parse_mode: 'Markdown',
            reply_markup: {
                inline_keyboard: buttons
            }
        };

        await this.bot.sendMessage(chatId, message, options);
    }

    // Handle callback for back to main
    async handleCallback(query) {
        const chatId = query.message.chat.id;
        const data = query.data;

        if (data === 'back_to_main') {
            // Import here to avoid circular
            const BotKeyboard = (await import('./keyboard.js')).default;
            await this.bot.sendMessage(
                chatId,
                '🤖 *Main Menu*\n\nSelect a menu:',
                {
                    parse_mode: 'Markdown',
                    ...BotKeyboard.mainMenu()
                }
            );
        }

        await this.bot.answerCallbackQuery(query.id);
    }
}

export default BotSearchOnt;