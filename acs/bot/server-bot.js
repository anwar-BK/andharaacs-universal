import TelegramBot from 'node-telegram-bot-api';
import sqlite3 from 'sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import BotKeyboard from './keyboard.js';
import BotGetDevice from './bot-getdevice.js';
import BotAllONT from './bot-allont.js';
import BotFilterODP from './bot-filter-odp.js';
import BotOntOffline from './bot-ontoffline.js';
import BotSearchOnt from './bot-search-ont.js';
import BotGetDetailDevice from './bot-getdetaildevice.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Database connection
const dbPath = path.join(__dirname, '../database.sqlite');
const db = new sqlite3.Database(dbPath);

// Global bot instance to prevent duplicates (Singleton Pattern)
let globalBot = null;

class TelegramBotServer {
    constructor() {
        this.bot = null; // Reference to globalBot
        this.botToken = null;
        this.chatIds = [];
        this.botGetDevice = null;
        this.botAllONT = null;
        this.botFilterODP = null;
        this.botOntOffline = null;
        this.botSearchOnt = null;
        this.botGetDetailDevice = null;
        this.expectingSearch = new Map(); // Track chats expecting search input: chatId => 'pppoe' or 'sn'
        this.searchResults = new Map(); // Track search results: chatId => { results, searchType, query }
        this.editSSIDContext = null; // Track SSID edit context: { chatId, deviceId, wifiIndex, type }
        this.editWANContext = null; // Track WAN edit context: { chatId, deviceId, type, step, data }
        this.deleteWANContext = new Map(); // Track delete WAN context: chatId_deviceId => { connections: [...] }
    }

    // Setup global error handlers to prevent crashes
    setupGlobalErrorHandlers() {
        // Handle unhandled promise rejections
        process.on('unhandledRejection', (reason, promise) => {
            console.error('❌ Unhandled Promise Rejection:', reason);
            // Don't crash the process, just log the error
        });

        // Handle uncaught exceptions
        process.on('uncaughtException', (error) => {
            console.error('❌ Uncaught Exception:', error);
            // Don't crash the process in production, just log the error
            // In development, you might want to exit: process.exit(1);
        });

        // Handle bot errors
        this.bot.on('error', (error) => {
            console.error('❌ Bot Error:', error);
        });

        // Handle webhook errors if using webhooks
        this.bot.on('webhook_error', (error) => {
            console.error('❌ Webhook Error:', error);
        });

        // Periodic cleanup of stale data to prevent memory leaks
        setInterval(() => {
            this.cleanupStaleData();
        }, 300000); // Clean up every 5 minutes
    }

    // Cleanup stale data to prevent memory leaks
    cleanupStaleData() {
        const now = Date.now();
        const maxAge = 30 * 60 * 1000; // 30 minutes

        // Clean up expectingSearch entries older than maxAge
        for (const [chatId, timestamp] of this.expectingSearch.entries()) {
            if (typeof timestamp === 'number' && (now - timestamp) > maxAge) {
                this.expectingSearch.delete(chatId);
            }
        }

        // Clean up searchResults entries older than maxAge
        for (const [chatId, data] of this.searchResults.entries()) {
            if (data.timestamp && (now - data.timestamp) > maxAge) {
                this.searchResults.delete(chatId);
            }
        }

        // Clean up deleteWANContext entries older than maxAge
        for (const [key, data] of this.deleteWANContext.entries()) {
            if (data.timestamp && (now - data.timestamp) > maxAge) {
                this.deleteWANContext.delete(key);
            }
        }
    }

    // Safely answer callback query to prevent crashes from expired queries
    async safeAnswerCallbackQuery(queryId) {
        try {
            await this.bot.answerCallbackQuery(queryId);
        } catch (error) {
            // Callback query might be expired, but this shouldn't crash the app
        }
    }
    async initialize() {
        // Initializing Telegram bot

        try {
            // Stop existing bot if any (check global instance)
            await this.stop();

            // Wait briefly for cleanup
            await new Promise(resolve => setTimeout(resolve, 1000));
            await new Promise(resolve => setTimeout(resolve, 1000));

            // Ambil bot token dan chat IDs dari database
            const settings = await this.getSettingsFromDB();

            if (!settings.enabled) {
                return false;
            }

            if (!settings.botToken) {
                return false;
            }

            this.botToken = settings.botToken;
            this.chatIds = settings.chatIds ? settings.chatIds.split(',').map(id => id.trim()) : [];

            // Creating bot instance

            // Create bot instance with retry logic for 409 conflicts
            let retryCount = 0;
            const maxRetries = 3;

            while (retryCount < maxRetries) {
                try {
                    // Create bot instance
                    globalBot = new TelegramBot(this.botToken, { polling: true });
                    this.bot = globalBot; // Set local reference

                    // Bot polling started, handlers will be set up

                    // Initialize bot modules
                    this.botGetDevice = new BotGetDevice();
                    this.botAllONT = new BotAllONT(this.bot);
                    this.botFilterODP = new BotFilterODP(this.bot);
                    this.botOntOffline = new BotOntOffline(this.bot);
                    this.botSearchOnt = new BotSearchOnt(this.bot, this);
                    this.botGetDetailDevice = new BotGetDetailDevice(this.bot);

                    // Setup event handlers
                    this.setupHandlers();

                    // Setup global error handlers to prevent crashes
                    this.setupGlobalErrorHandlers();

                    return true;

                } catch (error) {
                    console.error(`❌ Error creating bot instance (attempt ${retryCount + 1}/${maxRetries}):`, error.message);

                    // If it's a 409 conflict and we have retries left, wait and try again
                    if (error.message && error.message.includes('409') && retryCount < maxRetries - 1) {
                        retryCount++;
                        // Retrying bot initialization in 5 seconds
                        await new Promise(resolve => setTimeout(resolve, 5000));

                        // Clean up failed instance
                        if (globalBot) {
                            try {
                                globalBot.removeAllListeners();
                                globalBot = null;
                                this.bot = null;
                            } catch (cleanupError) {
                                console.error('⚠️ Error cleaning up failed bot instance:', cleanupError.message);
                            }
                        }
                        continue;
                    } else {
                        // No more retries or different error
                        throw error;
                    }
                }
            }
        } catch (error) {
            console.error('❌ Error inisialisasi bot:', error);
            return false;
        }
    }

    // Ambil settings dari database
    getSettingsFromDB() {
        return new Promise((resolve, reject) => {
            db.all(
                'SELECT key, value FROM settings WHERE key IN (?, ?, ?)',
                ['telegramBotToken', 'telegramChatIds', 'telegramBotEnabled'],
                (err, rows) => {
                    if (err) {
                        reject(err);
                    } else {
                        const settings = {
                            enabled: false // Default disabled
                        };
                        rows.forEach(row => {
                            if (row.key === 'telegramBotToken') {
                                settings.botToken = row.value;
                            } else if (row.key === 'telegramChatIds') {
                                settings.chatIds = row.value;
                            } else if (row.key === 'telegramBotEnabled') {
                                settings.enabled = row.value === 'true';
                            }
                        });
                        resolve(settings);
                    }
                }
            );
        });
    }

    // Check if chat ID is authorized
    isAuthorized(chatId) {
        // If no chat IDs configured, allow all (for initial setup)
        if (this.chatIds.length === 0) {
            return true;
        }
        return this.chatIds.includes(chatId.toString());
    }

    // Setup event handlers
    setupHandlers() {
        // Handler for /start command - Show Main Menu
        this.bot.onText(/\/start/, (msg) => {
            const chatId = msg.chat.id;

            // Check authorization
            if (!this.isAuthorized(chatId)) {
                this.bot.sendMessage(chatId, '🚫 *Not Authorized*\n\nYour chat ID is not registered.\nChat ID: `' + chatId + '`', { parse_mode: 'Markdown' });
                return;
            }

            this.bot.sendMessage(
                chatId,
                '🤖 *GenieACS Panel Bot*\n\n' +
                'Welcome! Manage your network devices with ease.\n\n' +
                '📋 *Main Features:*\n\n' +
                '📱 *ONT Device Management*\n' +
                '• Browse all ONT devices\n' +
                '• Filter by ODP location\n' +
                '• Check offline devices\n' +
                '• View device details and configurations\n\n' +
                '🔍 *Search & Find*\n' +
                '• Search by PPPoE username\n' +
                '• Search by Serial Number\n' +
                '• Quick device lookup\n\n' +
                'Select a menu option below to get started:',
                {
                    parse_mode: 'Markdown',
                    ...BotKeyboard.mainMenu()
                }
            );
        });

        // Handler for all text messages
        this.bot.on('message', async (msg) => {
            try {
                if (!msg.text || msg.text.startsWith('/')) return;

                const chatId = msg.chat.id;
                const text = msg.text;

                // Check authorization
                if (!this.isAuthorized(chatId)) {
                    this.bot.sendMessage(chatId, '🚫 *Not Authorized*\n\nYour chat ID is not registered.\nChat ID: `' + chatId + '`', { parse_mode: 'Markdown' });
                    return;
                }

                // Handle search input if expecting
                if (this.expectingSearch.has(chatId)) {
                    if (text === '/cancel_search') {
                        this.expectingSearch.delete(chatId);
                        const cancelMsg = await this.bot.sendMessage(chatId, '❌ *Search cancelled*', { parse_mode: 'Markdown' });
                        // Delete the message after 3 seconds
                        setTimeout(() => {
                            this.bot.deleteMessage(chatId, cancelMsg.message_id).catch(() => {});
                        }, 3000);
                        return;
                    }
                    const searchType = this.expectingSearch.get(chatId).type;
                    this.expectingSearch.delete(chatId);
                    await this.botSearchOnt.handleSearchOnt(chatId, text, searchType);
                    return;
                }

                // Handle SSID edit input if expecting
                if (this.editSSIDContext && this.editSSIDContext.chatId === chatId) {
                    await this.handleSSIDEditInput(msg);
                    return;
                }

                // Handle WAN edit input if expecting
                if (this.editWANContext && this.editWANContext.chatId === chatId) {
                    await this.handleWANEditInput(msg);
                    return;
                }

                // Handle tag input if expecting
                if (this.expectingTagInput && this.expectingTagInput.has(chatId)) {
                    const tagContext = this.expectingTagInput.get(chatId);
                    this.expectingTagInput.delete(chatId);
                    
                    if (text.toLowerCase() === 'cancel') {
                        await this.bot.sendMessage(chatId, '❌ *Tag operation cancelled*', { parse_mode: 'Markdown' });
                        return;
                    }
                    
                    if (tagContext.action === 'add') {
                        await this.handleAddTagExecute(chatId, tagContext.deviceId, text);
                    }
                    return;
                }

            // Handle ONT Device menu
            if (text === '📱 ONT Device') {
                this.bot.sendMessage(
                    chatId,
                    '📱 *ONT Device Management*\n\nManage and monitor your ONT devices:\n\n• **All ONT**: View all devices with pagination\n• **Filter By ODP**: Search devices by Optical Distribution Point\n• **ONT Offline**: Show only offline devices\n\nSelect an option below:',
                    {
                        parse_mode: 'Markdown',
                        ...BotKeyboard.ontDeviceMenu()
                    }
                );
            }
            // Handle Back button
            else if (text === '« Back') {
                this.bot.sendMessage(
                    chatId,
                    '🤖 *GenieACS Panel Bot*\n\n' +
                    'Welcome! Manage your network devices with ease.\n\n' +
                    '📋 *Main Features:*\n\n' +
                    '📱 *ONT Device Management*\n' +
                    '• Browse all ONT devices\n' +
                    '• Filter by ODP location\n' +
                    '• Check offline devices\n' +
                    '• View device details and configurations\n\n' +
                    '🔍 *Search & Find*\n' +
                    '• Search by PPPoE username\n' +
                    '• Search by Serial Number\n' +
                    '• Quick device lookup\n\n' +
                    'Select a menu option below to get started:',
                    {
                        parse_mode: 'Markdown',
                        ...BotKeyboard.mainMenu()
                    }
                );
            }
            // Handle Search Ont
            else if (text === '🔍 Search Ont') {
                const options = {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                { text: '🔍 Search by PPPoE', callback_data: 'search_pppoe' },
                                { text: '🔍 Search by SN', callback_data: 'search_sn' }
                            ]
                        ]
                    }
                };
                this.bot.sendMessage(chatId, '🔍 *Search ONT*\n\nChoose how you want to search for devices:\n• **PPPoE**: Search by PPPoE username\n• **SN**: Search by Serial Number\n\nMinimum 3 characters required.', { parse_mode: 'Markdown', ...options });
            }
            // Handle ONT Device submenu options
            else if (text === '📱 All ONT') {
                await this.botAllONT.handleAllONT(chatId);
            }
            else if (text === '🔍 Filter By ODP') {
                await this.botFilterODP.handleShowODPList(chatId);
            }
            else if (text === '🔴 ONT Offline') {
                await this.botOntOffline.handleOntOffline(chatId);
            }
            } catch (error) {
                console.error('❌ Critical error in message handler:', error);
                try {
                    await this.bot.sendMessage(msg.chat.id, '❌ *Error Processing Message*\n\nAn unexpected error occurred. Please try again.', { parse_mode: 'Markdown' });
                } catch (sendError) {
                    console.error('❌ Failed to send error message:', sendError);
                }
            }
        });

        // Handler for callback query (button press)
        this.bot.on('callback_query', async (query) => {
            try {
                const chatId = query.message.chat.id;

            // Handle pagination callbacks
            if (query.data.startsWith('allont_page_')) {
                await this.botAllONT.handlePaginationCallback(query);
            }
            // Handle ODP callbacks
            else if (query.data.startsWith('odp_')) {
                await this.botFilterODP.handleCallback(query);
            }
            // Handle ONT Offline pagination
            else if (query.data.startsWith('ontoffline_page_')) {
                await this.botOntOffline.handlePaginationCallback(query);
            }
            // Handle search callbacks
            else if (query.data === 'search_pppoe') {
                this.expectingSearch.set(chatId, { type: 'pppoe', timestamp: Date.now() });
                const options = {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: '❌ Cancel Search', callback_data: 'cancel_search' }]
                        ]
                    }
                };
                await this.bot.sendMessage(chatId, '🔍 *Search by PPPoE*\n\nEnter PPPoE username (minimum 3 characters):', { parse_mode: 'Markdown', ...options });
                await this.safeAnswerCallbackQuery(query.id);
            }
            else if (query.data === 'search_sn') {
                this.expectingSearch.set(chatId, { type: 'sn', timestamp: Date.now() });
                const options = {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: '❌ Cancel Search', callback_data: 'cancel_search' }]
                        ]
                    }
                };
                await this.bot.sendMessage(chatId, '🔍 *Search by SN*\n\nEnter Serial Number (minimum 3 characters):', { parse_mode: 'Markdown', ...options });
                await this.safeAnswerCallbackQuery(query.id);
            }
            else if (query.data === 'cancel_search') {
                this.expectingSearch.delete(chatId);
                const cancelMsg = await this.bot.sendMessage(chatId, '❌ *Search cancelled*', { parse_mode: 'Markdown' });
                // Delete the message after 3 seconds
                setTimeout(() => {
                    this.bot.deleteMessage(chatId, cancelMsg.message_id).catch(() => {});
                }, 3000);
                await this.safeAnswerCallbackQuery(query.id);
            }
            // Handle search pagination
            else if (query.data.startsWith('search_page_')) {
                const page = parseInt(query.data.replace('search_page_', ''));
                await this.botSearchOnt.displaySearchResults(chatId, page);
                await this.safeAnswerCallbackQuery(query.id);
            }
            // Handle device detail callbacks
            else if (query.data.startsWith('detail_')) {
                await this.botGetDetailDevice.handleDeviceDetail(query);
            }
            // Handle SSID menu
            else if (query.data.startsWith('ssid_menu_')) {
                await this.handleSSIDMenu(query);
            }
            // Handle edit SSID name
            else if (query.data.startsWith('edit_ssid_name_')) {
                await this.handleEditSSIDName(query);
            }
            // Handle edit SSID enable/disable
            else if (query.data.startsWith('edit_ssid_enable_')) {
                await this.handleEditSSIDEnable(query);
            }
            // Handle edit SSID password
            else if (query.data.startsWith('edit_ssid_pass_')) {
                await this.handleEditSSIDPassword(query);
            }
            // Handle edit SSID
            else if (query.data.startsWith('edit_ssid_')) {
                await this.handleEditSSID(query);
            }
            // Handle WAN menu
            else if (query.data.startsWith('wan_menu_')) {
                await this.handleWANMenu(query);
            }
            // Handle add WAN PPP
            else if (query.data.startsWith('wan_add_ppp_')) {
                await this.handleAddWANPPP(query);
            }
            // Handle add WAN Bridge
            else if (query.data.startsWith('wan_add_bridge_')) {
                await this.handleAddWANBridge(query);
            }
            // Handle summon WAN
            else if (query.data.startsWith('summon_wan_')) {
                await this.handleSummonWAN(query);
            }
            // Handle summon WiFi
            else if (query.data.startsWith('summon_wifi_')) {
                await this.handleSummonWiFi(query);
            }
            // Handle WAN binding toggle
            else if (query.data.startsWith('wan_bind_toggle_')) {
                await this.handleWANBindingToggle(query);
            }
            // Handle WAN binding done
            else if (query.data === 'wan_bind_done') {
                await this.handleWANBindingDone(query);
            }
            // Handle WAN confirm PPP
            else if (query.data === 'confirm_wan_ppp') {
                await this.handleConfirmWANPPP(query);
            }
            // Handle WAN confirm Bridge
            else if (query.data === 'confirm_wan_bridge') {
                await this.handleConfirmWANBridge(query);
            }
            // Handle WAN cancel
            else if (query.data === 'cancel_wan') {
                await this.handleCancelWAN(query);
            }
            // Handle delete WAN menu
            else if (query.data.startsWith('wan_del_menu_')) {
                await this.handleDeleteWANMenu(query);
            }
            // Handle delete WAN connection
            else if (query.data.startsWith('wan_del_conn_')) {
                await this.handleDeleteWANConnection(query);
            }
            // Handle confirm delete WAN
            else if (query.data.startsWith('confirm_del_wan_')) {
                await this.handleConfirmDeleteWAN(query);
            }
            // Handle summon device
            else if (query.data.startsWith('summon_')) {
                await this.handleSummonDevice(query);
            }
            // Handle reboot confirmation
            else if (query.data.startsWith('reboot_confirm_')) {
                await this.handleRebootConfirm(query);
            }
            // Handle reboot execution
            else if (query.data.startsWith('reboot_execute_')) {
                await this.handleRebootExecute(query);
            }
            // Handle tags menu
            else if (query.data.startsWith('tags_menu_')) {
                await this.handleTagsMenu(query);
            }
            // Handle add tag
            else if (query.data.startsWith('add_tag_')) {
                await this.handleAddTag(query);
            }
            // Handle remove tag confirmation
            else if (query.data.startsWith('remove_tag_confirm_')) {
                await this.handleRemoveTagConfirm(query);
            }
            // Handle remove tag
            else if (query.data.startsWith('remove_tag_')) {
                await this.handleRemoveTag(query);
            }
            // Handle back to ONT menu
            else if (query.data === 'back_to_ont_menu') {
                const options = BotKeyboard.ontDeviceMenu();
                await this.bot.sendMessage(
                    chatId,
                    '📱 *ONT Device Management*\n\nManage and monitor your ONT devices:\n\n• **All ONT**: View all devices with pagination\n• **Filter By ODP**: Search devices by Optical Distribution Point\n• **ONT Offline**: Show only offline devices\n\nSelect an option below:',
                    {
                        parse_mode: 'Markdown',
                        ...options
                    }
                );
                await this.safeAnswerCallbackQuery(query.id);
            }
            // Ignore noop callbacks
            else if (query.data === 'noop') {
                await this.safeAnswerCallbackQuery(query.id);
            }
            } catch (error) {
                console.error('❌ Critical error in callback query handler:', error);
                try {
                    await this.safeAnswerCallbackQuery(query.id, { text: 'An error occurred. Please try again.' });
                } catch (answerError) {
                    console.error('❌ Failed to answer callback query:', answerError);
                }
            }
        });

        // Error handler
        this.bot.on('polling_error', (error) => {
            console.error('⚠️  Polling error:', error.message || error);

            // If it's a 409 conflict, log it specifically
            if (error.message && error.message.includes('409')) {
                console.error('🚨 409 Conflict detected - multiple bot instances may be running');
                console.error('💡 Suggestion: Check if another instance of this bot is running');
            }
        });
    }

    // Send message ke semua chat IDs yang terdaftar
    async sendMessage(text, options = {}) {
        if (!this.bot || this.chatIds.length === 0) {
            return false;
        }

        try {
            const promises = this.chatIds.map(chatId =>
                this.bot.sendMessage(chatId, text, options)
            );
            await Promise.all(promises);
            return true;
        } catch (error) {
            console.error('❌ Error mengirim pesan:', error);
            return false;
        }
    }

    // Send message ke specific chat ID
    async sendMessageToChat(chatId, text, options = {}) {
        if (!this.bot) {
            return false;
        }

        try {
            await this.bot.sendMessage(chatId, text, options);
            return true;
        } catch (error) {
            console.error('❌ Error mengirim pesan:', error);
            return false;
        }
    }

    // Stop bot
    async stop() {
        // Stopping Telegram bot

        // Stop currently active global bot
        if (globalBot) {
            const botToStop = globalBot;
            globalBot = null; // Clear global ref immediately
            this.bot = null;  // Clear local ref

            try {
                // Remove all listeners first to prevent any new events
                botToStop.removeAllListeners();

                // Stopping polling
                await botToStop.stopPolling({ cancel: true });

                // Force cleanup - try to terminate any remaining connections
                if (botToStop._polling) {
                    botToStop._polling = null;
                }
                if (botToStop._request) {
                    botToStop._request = null;
                }

                // Short wait for cleanup
                await new Promise(resolve => setTimeout(resolve, 1000));

                // Bot stopped successfully
            } catch (error) {
                console.error('⚠️  Error during bot stop (continuing):', error.message);
            }
        }
        // Fallback for local instance
        else if (this.bot) {
            const botToStop = this.bot;
            this.bot = null;
            try {
                botToStop.removeAllListeners();
                await botToStop.stopPolling({ cancel: true });

                // Force cleanup
                if (botToStop._polling) {
                    botToStop._polling = null;
                }
                if (botToStop._request) {
                    botToStop._request = null;
                }

                await new Promise(resolve => setTimeout(resolve, 1000));
                // Local bot instance stopped
            } catch (e) {
                console.error('⚠️  Error stopping local bot (continuing):', e.message);
            }
        } else {
            // No active bot instance to stop
        }
    }

    // Handle SSID menu
    async handleSSIDMenu(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('ssid_menu_', '');

        try {
            await this.bot.sendMessage(chatId, '⏳ Fetching WiFi configuration...');

            // Get device details
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            // Format WiFi information
            let message = `📶 *WiFi Configuration*\n`;
            message += `Device: \`${deviceDetails.deviceInfo.serialNumber}\`\n`;
            message += `─────────────────────\n\n`;

            const wifiArray = this.wifiInfoToArray(deviceDetails.wifiInfo);
            if (wifiArray.length > 0) {
                wifiArray.forEach(wifi => {
                    // Check if WiFi is enabled (handle different value types: 1, true, TRUE)
                    const enabledValue = wifi.enabled?.value;
                    const wifiStatus = (enabledValue === 1 || enabledValue === true || enabledValue === 'TRUE' || enabledValue === 'true') ? '✅ Enabled' : '❌ Disabled';
                    const ssidName = wifi.ssid?.value || 'N/A';
                    const password = wifi.password?.value || '••••••••';
                    const channel = wifi.channel?.value || 'Auto';
                    const stations = wifi.stations?.value || 0;
                    const securityType = wifi.security?.normalizedValue || wifi.security?.rawValue || wifi.beaconType?.value || 'N/A';

                    message += `*SSID ${wifi.index}:* \`${ssidName}\`\n`;
                    message += `├ Status: ${wifiStatus}\n`;
                    message += `├ Security: ${securityType}\n`;
                    message += `├ Password: \`${password}\`\n`;
                    message += `├ Channel: ${channel}\n`;
                    message += `└ Connected: ${stations} devices\n\n`;
                });
            } else {
                message += `No WiFi configured\n`;
            }

            const keyboard = {
                inline_keyboard: []
            };

            // Add summon WiFi button
            keyboard.inline_keyboard.push([
                { text: '🔄 Summon WiFi', callback_data: `summon_wifi_${deviceId}` }
            ]);

            // Add edit buttons for each WiFi interface
            if (wifiArray.length > 0) {
                wifiArray.forEach(wifi => {
                    const ssidName = wifi.ssid?.value || 'N/A';
                    const enabledValue = wifi.enabled?.value;
                    const isEnabled = (enabledValue === 1 || enabledValue === true || enabledValue === 'TRUE' || enabledValue === 'true');
                    const statusIcon = isEnabled ? '✅' : '❌';

                    keyboard.inline_keyboard.push([
                        { text: `${statusIcon} Edit ${ssidName}`, callback_data: `edit_ssid_${wifi.index}_${deviceId.substring(0, 100)}` }
                    ]);
                });
            }

            // Add back button
            keyboard.inline_keyboard.push([
                { text: '⬅️ Back to Device', callback_data: `detail_${deviceId.substring(0, 100)}` }
            ]);

            await this.bot.sendMessage(chatId, message, {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            });

        } catch (error) {
            console.error('Error handling SSID menu:', error);
            await this.bot.sendMessage(chatId, '❌ *Error fetching WiFi configuration*', { parse_mode: 'Markdown' });
        }

        // Only answer callback query if it's a real query (not a fake one from refresh)
        if (query.id) {
            await this.safeAnswerCallbackQuery(query.id);
        }
    }

    // Handle edit SSID
    async handleEditSSID(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('edit_ssid_', '').split('_');
        const wifiIndex = parts[0];
        const deviceId = parts.slice(1).join('_');

        try {
            // Get device details to show current configuration
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            const wifiArray = this.wifiInfoToArray(deviceDetails.wifiInfo);
            const wifi = wifiArray.find(w => w.index === wifiIndex);

            if (!wifi) {
                await this.bot.sendMessage(chatId, `❌ *WiFi interface ${wifiIndex} not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            const currentSSID = wifi.ssid?.value || 'N/A';
            const currentPassword = wifi.password?.value || 'N/A';

            const enabledValue = wifi.enabled?.value;
            const isEnabled = (enabledValue === 1 || enabledValue === true || enabledValue === 'TRUE' || enabledValue === 'true');

            const message = `📝 *Edit WiFi Configuration*\n` +
                `Device: \`${deviceDetails.deviceInfo.serialNumber}\`\n` +
                `SSID ${wifiIndex}: \`${currentSSID}\`\n\n` +
                `*Current Settings:*\n` +
                `├ Status: ${isEnabled ? '✅ Enabled' : '❌ Disabled'}\n` +
                `├ SSID: \`${currentSSID}\`\n` +
                `└ Password: \`${currentPassword}\`\n\n` +
                `Choose what to edit:`;

            const keyboard = {
                inline_keyboard: [
                    [
                        { text: `${isEnabled ? '❌ Disable' : '✅ Enable'} WiFi`, callback_data: `edit_ssid_enable_${wifiIndex}_${deviceId.substring(0, 100)}` }
                    ],
                    [
                        { text: '📝 Edit SSID', callback_data: `edit_ssid_name_${wifiIndex}_${deviceId.substring(0, 100)}` },
                        { text: '🔑 Edit Password', callback_data: `edit_ssid_pass_${wifiIndex}_${deviceId.substring(0, 100)}` }
                    ],
                    [
                        { text: '⬅️ Back to SSID Menu', callback_data: `ssid_menu_${deviceId.substring(0, 100)}` }
                    ]
                ]
            };

            await this.bot.sendMessage(chatId, message, {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            });

        } catch (error) {
            console.error('Error handling edit SSID:', error);
            await this.bot.sendMessage(chatId, '❌ *Error loading WiFi edit menu*', { parse_mode: 'Markdown' });
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle edit SSID enable/disable toggle
    async handleEditSSIDEnable(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('edit_ssid_enable_', '').split('_');
        const wifiIndex = parts[0];
        const deviceId = parts.slice(1).join('_');

        try {
            // Get device details
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            const wifiArray = this.wifiInfoToArray(deviceDetails.wifiInfo);
            const wifi = wifiArray.find(w => w.index === wifiIndex);

            if (!wifi) {
                await this.bot.sendMessage(chatId, `❌ *WiFi interface ${wifiIndex} not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            // Determine current state and new state
            const currentEnabled = wifi.enabled?.value;
            const isCurrentlyEnabled = (currentEnabled === 1 || currentEnabled === true || currentEnabled === 'TRUE' || currentEnabled === 'true');
            const newEnabledState = !isCurrentlyEnabled;
            const newEnabledValue = newEnabledState ? 1 : 0;

            // Show loading message
            const loadingMsg = await this.bot.sendMessage(chatId,
                `⏳ *${newEnabledState ? 'Enabling' : 'Disabling'} WiFi ${wifiIndex}...*`,
                { parse_mode: 'Markdown' }
            );

            // Set the enable parameter
            const result = await this.setWiFiParameter(deviceId, wifi.enabled.path, newEnabledValue, 'xsd:boolean');

            if (result.success) {
                // Success
                const successMsg = await this.bot.sendMessage(chatId,
                    `✅ *WiFi ${wifiIndex} ${newEnabledState ? 'Enabled' : 'Disabled'} Successfully*\n\n` +
                    `Device: \`${deviceDetails.deviceInfo.serialNumber}\`\n` +
                    `WiFi ${wifiIndex}: ${newEnabledState ? '✅ Enabled' : '❌ Disabled'}\n\n` +
                    `The device may take a few moments to apply the changes.`,
                    { parse_mode: 'Markdown' }
                );

                // Delete loading and success messages after 3 seconds, then show updated SSID menu
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);
                        await this.bot.deleteMessage(chatId, successMsg.message_id);

                        // Show updated SSID menu
                        const fakeQuery = { message: { chat: { id: chatId } }, data: `ssid_menu_${deviceId}` };
                        await this.handleSSIDMenu(fakeQuery);
                    } catch (error) {
                        console.error('Error showing updated SSID menu:', error);
                    }
                }, 3000);

            } else {
                // Error
                await this.bot.sendMessage(chatId,
                    `❌ *Failed to ${newEnabledState ? 'Enable' : 'Disable'} WiFi ${wifiIndex}*\n\n${result.message || 'Unknown error occurred'}`,
                    { parse_mode: 'Markdown' }
                );
            }

        } catch (error) {
            console.error('Error toggling WiFi enable state:', error);
            await this.bot.sendMessage(chatId, '❌ *Error updating WiFi status*', { parse_mode: 'Markdown' });
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle edit SSID name
    async handleEditSSIDName(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('edit_ssid_name_', '').split('_');
        const wifiIndex = parts[0];
        const deviceId = parts.slice(1).join('_');

        // Store edit context for this chat
        this.editSSIDContext = {
            chatId,
            deviceId,
            wifiIndex,
            type: 'ssid'
        };

        const message = `<b>📝 Edit SSID Name</b>\n\n` +
            `Enter the new SSID name for SSID ${wifiIndex}:\n\n` +
            `• Maximum 32 characters\n` +
            `• Most characters are allowed\n\n` +
            `Send the new SSID name as a message:`;

        const keyboard = {
            inline_keyboard: [
                [{ text: '❌ Cancel', callback_data: `edit_ssid_${wifiIndex}_${deviceId.substring(0, 100)}` }]
            ]
        };

        await this.bot.sendMessage(chatId, message, {
            parse_mode: 'HTML',
            reply_markup: keyboard
        });

        // Don't answer callback query here - user will send a message next
        // await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle edit SSID password
    async handleEditSSIDPassword(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('edit_ssid_pass_', '').split('_');
        const wifiIndex = parts[0];
        const deviceId = parts.slice(1).join('_');

        // Store edit context for this chat
        this.editSSIDContext = {
            chatId,
            deviceId,
            wifiIndex,
            type: 'password'
        };

        const message = `<b>🔑 Edit WiFi Password</b>\n\n` +
            `Enter the new password for SSID ${wifiIndex}:\n\n` +
            `• Minimum 8 characters\n` +
            `• Maximum 63 characters\n\n` +
            `Send the new password as a message:`;

        const keyboard = {
            inline_keyboard: [
                [{ text: '❌ Cancel', callback_data: `edit_ssid_${wifiIndex}_${deviceId.substring(0, 100)}` }]
            ]
        };

        await this.bot.sendMessage(chatId, message, {
            parse_mode: 'HTML',
            reply_markup: keyboard
        });

        // Don't answer callback query here - user will send a message next
        // await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle SSID edit input from user messages
    async handleSSIDEditInput(msg) {
        const chatId = msg.chat.id;
        const text = msg.text.trim();
        const context = this.editSSIDContext;

        if (!context || context.chatId !== chatId) {
            return;
        }

        try {
            // Validate input
            if (context.type === 'ssid') {
                if (text.length === 0) {
                    await this.bot.sendMessage(chatId, '❌ *Invalid SSID*\n\nSSID cannot be empty. Please try again:', { parse_mode: 'Markdown' });
                    return;
                }
                if (text.length > 32) {
                    await this.bot.sendMessage(chatId, '❌ *Invalid SSID*\n\nSSID must be 32 characters or less. Please try again:', { parse_mode: 'Markdown' });
                    return;
                }
                if (!/^[\x20-\x7E]+$/.test(text)) {
                    await this.bot.sendMessage(chatId, '❌ *Invalid SSID*\n\nSSID contains invalid characters. Please use printable ASCII characters only. Please try again:', { parse_mode: 'Markdown' });
                    return;
                }
            } else if (context.type === 'password') {
                if (text.length < 8) {
                    await this.bot.sendMessage(chatId, '❌ *Invalid Password*\n\nPassword must be at least 8 characters. Please try again:', { parse_mode: 'Markdown' });
                    return;
                }
                if (text.length > 63) {
                    await this.bot.sendMessage(chatId, '❌ *Invalid Password*\n\nPassword must be 63 characters or less. Please try again:', { parse_mode: 'Markdown' });
                    return;
                }
            }

            // Get device details to find the parameter path
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(context.deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, '❌ *Device not found*', { parse_mode: 'Markdown' });
                this.editSSIDContext = null;
                return;
            }

            const wifiArray = this.wifiInfoToArray(deviceDetails.wifiInfo);
            const wifi = wifiArray.find(w => w.index === context.wifiIndex);

            if (!wifi) {
                await this.bot.sendMessage(chatId, `❌ *WiFi interface ${context.wifiIndex} not found*`, { parse_mode: 'Markdown' });
                this.editSSIDContext = null;
                return;
            }

            // Determine parameter path and value
            let parameterPath, parameterValue, parameterType = 'xsd:string';

            if (context.type === 'ssid') {
                // Use .SSID path directly (most TR-069 devices use this for setting SSID name)
                parameterPath = wifi.ssid.path;
                parameterValue = text;
            } else if (context.type === 'password') {
                parameterPath = wifi.password.path;
                parameterValue = text;
            }

            // Show loading message
            const loadingMsg = await this.bot.sendMessage(chatId, '⏳ *Updating WiFi configuration...*', { parse_mode: 'Markdown' });

            // Set the parameter using the API
            const result = await this.setWiFiParameter(context.deviceId, parameterPath, parameterValue, parameterType, context.wifiIndex);

            if (result.success) {
                // Success - show updated configuration
                const successMsg = await this.bot.sendMessage(chatId,
                    `✅ *WiFi ${context.type === 'ssid' ? 'SSID' : 'Password'} Updated Successfully*\n\n` +
                    `Device: \`${deviceDetails.deviceInfo.serialNumber}\`\n` +
                    `WiFi ${context.wifiIndex}: ${context.type === 'ssid' ? `\`${parameterValue}\`` : 'Password updated'}\n\n` +
                    `🔄 *Summoning device to refresh parameters...*`,
                    { parse_mode: 'Markdown' }
                );

                // Immediately show updated SSID menu
                try {
                    // Delete loading message
                    await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                    // Summon device to refresh parameters before showing updated menu
                    const summonResult = await this.summonDevice(context.deviceId);
                    if (summonResult.success) {
                    } else {
                    }

                    // Wait a moment for summon to take effect
                    await new Promise(resolve => setTimeout(resolve, 1000));

                    // Show updated SSID menu
                    const fakeQuery = { message: { chat: { id: chatId } }, data: `ssid_menu_${context.deviceId}` };
                    await this.handleSSIDMenu(fakeQuery);

                    // Delete success message after showing menu
                    setTimeout(async () => {
                        try {
                            await this.bot.deleteMessage(chatId, successMsg.message_id);
                        } catch (error) {
                            // Ignore delete errors
                        }
                    }, 2000);

                } catch (error) {
                    console.error('Error showing updated SSID menu:', error);
                    // If refresh fails, just show success message
                    setTimeout(async () => {
                        try {
                            await this.bot.deleteMessage(chatId, loadingMsg.message_id);
                        } catch (error) {
                            // Ignore delete errors
                        }
                    }, 2000);
                }

            } else {
                // Error - delete loading message and show error
                try {
                    await this.bot.deleteMessage(chatId, loadingMsg.message_id);
                } catch (error) {
                    // Ignore delete errors
                }

                await this.bot.sendMessage(chatId,
                    `❌ *Failed to Update WiFi ${context.type === 'ssid' ? 'SSID' : 'Password'}*\n\n${result.message || 'Unknown error occurred'}`,
                    { parse_mode: 'Markdown' }
                );
            }

        } catch (error) {
            console.error('Error handling SSID edit input:', error);

            // Clean up loading message on error
            try {
                await this.bot.deleteMessage(chatId, loadingMsg.message_id);
            } catch (deleteError) {
                // Ignore delete errors
            }

            await this.bot.sendMessage(chatId, '❌ *Error updating WiFi configuration*', { parse_mode: 'Markdown' });
        }

        // Clear the edit context
        this.editSSIDContext = null;
    }

    // Set WiFi parameter(s) using the API
    async setWiFiParameter(deviceId, parameterPath, parameterValue, parameterType = 'xsd:string', wifiIndex = null) {
        // Handle password setting to multiple paths
        if (parameterPath.includes('KeyPassphrase') || parameterPath.includes('PreSharedKey')) {
            return this.setWiFiPassword(deviceId, parameterValue, wifiIndex);
        }

        // Handle single parameter
        return this.setSingleWiFiParameter(deviceId, parameterPath, parameterValue, parameterType);
    }

    // Set WiFi password to both KeyPassphrase and PreSharedKey paths
    async setWiFiPassword(deviceId, password, wifiIndex = null) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise((resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        reject(new Error('Database error'));
                        return;
                    }

                    if (!row || !row.value) {
                        db.close();
                        reject(new Error('GenieACS URL not configured'));
                        return;
                    }

                    const baseUrl = row.value;
                    db.close();

                    // Get device details to determine correct password paths
                    const { getDetailDevice } = await import('../getdetaildevice.js');
                    const deviceDetails = await getDetailDevice(deviceId);

                    if (!deviceDetails) {
                        resolve({
                            success: false,
                            message: 'Device not found'
                        });
                        return;
                    }

                    // Build parameter values for both password paths
                    const parameterValues = [];
                    
                    if (wifiIndex !== null) {
                        // Set both password paths for the specific WiFi interface
                        const keyPassphrasePath = `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${wifiIndex}.KeyPassphrase`;
                        const preSharedKeyPath = `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${wifiIndex}.PreSharedKey.1.KeyPassphrase`;
                        
                        parameterValues.push([keyPassphrasePath, password, 'xsd:string']);
                        parameterValues.push([preSharedKeyPath, password, 'xsd:string']);
                    } else {
                        // Fallback: use paths from device details
                        const wifiArray = this.wifiInfoToArray(deviceDetails.wifiInfo);
                        
                        // Find the WiFi interface that has password path
                        for (const wifi of wifiArray) {
                            if (wifi.password && wifi.password.path) {
                                parameterValues.push([wifi.password.path, password, 'xsd:string']);
                            }
                        }
                    }

                    if (parameterValues.length === 0) {
                        resolve({
                            success: false,
                            message: 'No password parameter paths found'
                        });
                        return;
                    }

                    // Create task payload with multiple parameters
                    const taskPayload = {
                        name: 'setParameterValues',
                        parameterValues: parameterValues
                    };

                    // Create task in GenieACS
                    const taskUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=3000&connection_request`;

                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

                    fetch(taskUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json'
                        },
                        body: JSON.stringify(taskPayload),
                        signal: controller.signal
                    })
                    .then(response => {
                        clearTimeout(timeoutId);
                        if (!response.ok) {
                            throw new Error(`GenieACS returned ${response.status}`);
                        }
                        return response.json().catch(() => null);
                    })
                    .then(result => {
                        resolve({
                            success: true,
                            message: `Password set successfully to ${parameterValues.length} parameter(s)`,
                            deviceId,
                            parameterPaths: parameterValues.map(p => p[0]),
                            parameterValue: password,
                            taskResponse: result
                        });
                    })
                    .catch(error => {
                        clearTimeout(timeoutId);
                        console.error('Error setting WiFi password:', error);
                        resolve({
                            success: false,
                            message: error.message || 'Failed to set password'
                        });
                    });
                });
            });
        } catch (error) {
            console.error('Critical error in setWiFiPassword:', error);
            return {
                success: false,
                message: 'Critical error occurred'
            };
        }
    }

    // Set single WiFi parameter
    async setSingleWiFiParameter(deviceId, parameterPath, parameterValue, parameterType = 'xsd:string') {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise((resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        reject(new Error('Database error'));
                        return;
                    }

                    if (!row || !row.value) {
                        db.close();
                        reject(new Error('GenieACS URL not configured'));
                        return;
                    }

                    const baseUrl = row.value;
                    db.close();

                    // Create task payload
                    const taskPayload = {
                        name: 'setParameterValues',
                        parameterValues: [[parameterPath, parameterValue, parameterType]]
                    };

                    // Create task in GenieACS
                    const taskUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?timeout=3000&connection_request`;

                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

                    fetch(taskUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json'
                        },
                        body: JSON.stringify(taskPayload),
                        signal: controller.signal
                    })
                    .then(response => {
                        clearTimeout(timeoutId);
                        if (!response.ok) {
                            throw new Error(`GenieACS returned ${response.status}`);
                        }
                        return response.json().catch(() => null);
                    })
                    .then(result => {
                        resolve({
                            success: true,
                            message: 'Parameter set successfully',
                            deviceId,
                            parameterPath,
                            parameterValue,
                            taskResponse: result
                        });
                    })
                    .catch(error => {
                        clearTimeout(timeoutId);
                        console.error('Error setting WiFi parameter:', error);
                        resolve({
                            success: false,
                            message: error.message || 'Failed to set parameter'
                        });
                    });
                });
            });
        } catch (error) {
            console.error('Critical error in setSingleWiFiParameter:', error);
            return {
                success: false,
                message: 'Critical error occurred'
            };
        }
    }

    // Handle WAN menu
    async handleWANMenu(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('wan_menu_', '');

        try {
            await this.bot.sendMessage(chatId, '⏳ Fetching WAN configuration...');

            // Get device details
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*`, { parse_mode: 'Markdown' });
                if (query.id) {
                    await this.safeAnswerCallbackQuery(query.id);
                }
                return;
            }

            // Format WAN information using helper function
            let message = `🌐 *WAN Configuration*\n`;
            message += `Device: \`${deviceDetails.deviceInfo.serialNumber}\`\n`;
            message += `─────────────────────\n\n`;

            // PPP Connections
            if (deviceDetails.wanConnections?.wanPPPConnections?.length > 0) {
                message += `*PPP Connections:*\n`;
                deviceDetails.wanConnections.wanPPPConnections.forEach((conn, idx) => {
                    const statusIcon = this.getStatusIcon(conn);
                    const name = conn.name?.value || `PPP ${idx + 1}`;
                    const service = conn.serviceList?.serviceList?.value || 'N/A';
                    const type = conn.connectionType?.value || 'N/A';

                    // Check NAT
                    const nat = this.isWanValueEnabled(conn.natEnabled?.value) ? '✅' : '❌';

                    const bindings = this.formatWanBindings(conn);

                    // Check TR069
                    const isTR069 = service.includes('TR069');
                    const managementLabel = isTR069 ? ' (Management)' : '';

                    message += `${statusIcon} \`${name}${managementLabel}\`\n`;
                    message += `├ Service: \`${service}\`\n`;
                    message += `├ Type: \`${type}\`\n`;
                    message += `├ Username: \`${conn.username?.value || 'N/A'}\`\n`;
                    if (!type.toLowerCase().includes('bridge')) {
                        message += `├ IP: \`${conn.externalIPAddress?.value || 'N/A'}\`\n`;
                    }
                    message += `├ VLAN: \`${conn.vlanInfo?.value || 'N/A'}\`\n`;
                    message += `├ NAT: ${nat}\n`;
                    message += `└ Bindings: \`${bindings}\`\n\n`;
                });
            }

            // IP Connections
            if (deviceDetails.wanConnections?.wanIPConnections?.length > 0) {
                message += `*IP Connections:*\n`;
                deviceDetails.wanConnections.wanIPConnections.forEach((conn, idx) => {
                    const statusIcon = this.getStatusIcon(conn);
                    const name = conn.name?.value || `Bridge ${idx + 1}`;
                    const service = conn.serviceList?.serviceList?.value || 'N/A';
                    const type = conn.connectionType?.value || 'N/A';
                    const vlan = conn.vlanInfo?.value || 'N/A';
                    // Check NAT (Not strictly needed for Bridge but good to have)
                    const nat = this.isWanValueEnabled(conn.natEnabled?.value) ? '✅' : '❌';
                    const bindings = this.formatWanBindings(conn);

                    // Check TR069
                    const isTR069 = service.includes('TR069');
                    const managementLabel = isTR069 ? ' (Management)' : '';

                    message += `${statusIcon} \`${name}${managementLabel}\`\n`;
                    message += `├ Service: \`${service}\`\n`;
                    message += `├ Type: \`${type}\`\n`;
                    message += `├ VLAN: \`${vlan}\`\n`;
                    if (!type.toLowerCase().includes('bridge')) {
                        message += `├ IP: \`${conn.externalIPAddress?.value || 'N/A'}\`\n`;
                    }
                    message += `└ Bindings: \`${bindings}\`\n\n`;
                });
            }

            if ((!deviceDetails.wanConnections?.wanPPPConnections || deviceDetails.wanConnections.wanPPPConnections.length === 0) &&
                (!deviceDetails.wanConnections?.wanIPConnections || deviceDetails.wanConnections.wanIPConnections.length === 0)) {
                message += `No WAN connections configured\n`;
            }

            const keyboard = this.createWanMenuKeyboard(deviceId);

            await this.bot.sendMessage(chatId, message, {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            });

        } catch (error) {
            console.error('Error handling WAN menu:', error);
            await this.bot.sendMessage(chatId, '❌ *Error fetching WAN configuration*', { parse_mode: 'Markdown' });
        }

        if (query.id) {
            await this.safeAnswerCallbackQuery(query.id);
        }
    }

    // Handle summon device
    async handleSummonDevice(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('summon_', '');

        let loadingMsg = null;

        try {
            loadingMsg = await this.bot.sendMessage(chatId, '🔄 *Summoning Device...*\n\nRequesting device to refresh parameters.\n\n⏳ This may take a few moments...', { parse_mode: 'Markdown' });

            // Call the summon device function
            const result = await this.summonDevice(deviceId);

            if (result.success) {
                // Show success message
                const successMsg = await this.bot.sendMessage(
                    chatId,
                    `✅ *Device Summoned Successfully*\n\n📊 **Results:**\n• Parameters summoned: ${result.summoned || 0}\n• Failed: ${result.failed || 0}\n\nThe device has been requested to refresh its parameters.\n\n⏱️ Updated data may take 1-2 minutes to appear.`,
                    { parse_mode: 'Markdown' }
                );

                // Delete success message after 3 seconds, then show device details and delete loading
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, successMsg.message_id);
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                        // Get updated device details and show them
                        const { getDetailDevice } = await import('../getdetaildevice.js');
                        const deviceDetails = await getDetailDevice(deviceId);

                        if (deviceDetails) {
                            // Format and send updated device details
                            const message = this.botGetDetailDevice.formatDeviceDetails(deviceDetails, deviceId);
                            const options = {
                                parse_mode: 'Markdown',
                                reply_markup: this.botGetDetailDevice.createDeviceDetailKeyboard(deviceId)
                            };

                            await this.bot.sendMessage(chatId, message, options);
                        }
                    } catch (error) {
                        console.error('Error showing device details after summon success:', error);
                    }
                }, 3000);

            } else {
                // Show error message
                const errorMsg = await this.bot.sendMessage(
                    chatId,
                    `❌ *Summon Failed*\n\n${result.message || 'Unknown error occurred'}\n\nPlease try again later.`,
                    { parse_mode: 'Markdown' }
                );

                // Delete error message after 3 seconds, then show device details and delete loading
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, errorMsg.message_id);
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                        // Get device details and show them
                        const { getDetailDevice } = await import('../getdetaildevice.js');
                        const deviceDetails = await getDetailDevice(deviceId);

                        if (deviceDetails) {
                            // Format and send device details
                            const message = this.botGetDetailDevice.formatDeviceDetails(deviceDetails, deviceId);
                            const options = {
                                parse_mode: 'Markdown',
                                reply_markup: this.botGetDetailDevice.createDeviceDetailKeyboard(deviceId)
                            };

                            await this.bot.sendMessage(chatId, message, options);
                        }
                    } catch (error) {
                        console.error('Error showing device details after summon error:', error);
                    }
                }, 3000);
            }

        } catch (error) {
            console.error('Error summoning device:', error);

            // Show error message
            const errorMsg = await this.bot.sendMessage(
                chatId,
                '❌ *Summon Error*\n\nAn error occurred while summoning the device.',
                { parse_mode: 'Markdown' }
            );

            // Delete error message after 3 seconds, then show device details and delete loading
            setTimeout(async () => {
                try {
                    await this.bot.deleteMessage(chatId, errorMsg.message_id);
                    await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                    // Get device details and show them
                    const { getDetailDevice } = await import('../getdetaildevice.js');
                    const deviceDetails = await getDetailDevice(deviceId);

                    if (deviceDetails) {
                        // Format and send device details
                        const message = this.botGetDetailDevice.formatDeviceDetails(deviceDetails, deviceId);
                        const options = {
                            parse_mode: 'Markdown',
                            reply_markup: this.botGetDetailDevice.createDeviceDetailKeyboard(deviceId)
                        };

                        await this.bot.sendMessage(chatId, message, options);
                    }
                } catch (error) {
                    console.error('Error showing device details after summon exception:', error);
                }
            }, 3000);
        }

        // Answer the callback query (with error handling to prevent crashes)
        try {
            await this.bot.answerCallbackQuery(query.id);
        } catch (error) {
            // Callback query might be expired, but this shouldn't crash the app
        }
    }

    // Summon device parameters
    async summonDevice(deviceId) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise(async (resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL and Virtual Parameters from database
                db.all(
                    'SELECT key, value FROM settings WHERE key IN (?, ?, ?, ?, ?, ?)',
                    ['genieAcsUrl', 'vpPppoeUsername', 'vpWanBridge', 'vpRxPower', 'vpTemperature', 'vpActiveDevices'],
                    async (err, settings) => {
                        if (err) {
                            db.close();
                            reject(new Error('Database error'));
                            return;
                        }

                        // Convert settings array to object
                        const config = {};
                        settings.forEach(row => {
                            config[row.key] = row.value;
                        });

                        // Check if GenieACS URL is configured
                        if (!config.genieAcsUrl) {
                            db.close();
                            reject(new Error('GenieACS URL not configured'));
                            return;
                        }

                        const baseUrl = config.genieAcsUrl;

                        // Get virtual parameter names from database or use defaults
                        const vpPppoeUsername = config.vpPppoeUsername || 'VirtualParameters.pppoeUsername';
                        const vpWanBridge = config.vpWanBridge || 'VirtualParameters.WANBRIDGE';
                        const vpRxPower = config.vpRxPower || 'VirtualParameters.RXPower';
                        const vpTemperature = config.vpTemperature || 'VirtualParameters.gettemp';
                        const vpActiveDevices = config.vpActiveDevices || 'VirtualParameters.activedevices';

                        // Parameters to summon - matching getdevice.js projection
                        const parametersToSummon = [
                            'DeviceID.SerialNumber',
                            vpPppoeUsername,
                            vpWanBridge,
                            vpRxPower,
                            vpTemperature,
                            vpActiveDevices,
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.2.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.3.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.4.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.7.SSID',
                            'InternetGatewayDevice.LANDevice.1.WLANConfiguration.8.SSID'
                        ];

                        // GenieACS device-specific tasks endpoint
                        const deviceTasksUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?connection_request`;

                        let summonCount = 0;
                        let failedCount = 0;

                        try {
                            // Separate VirtualParameters and regular parameters
                            const virtualParams = [];
                            const regularParams = [];

                            parametersToSummon.forEach(param => {
                                if (param.startsWith('VirtualParameters.')) {
                                    virtualParams.push(param);
                                } else {
                                    regularParams.push(param);
                                }
                            });

                            // Batch summon VirtualParameters if any
                            if (virtualParams.length > 0) {
                                try {
                                    const taskData = {
                                        name: 'getParameterValues',
                                        parameterNames: virtualParams
                                    };

                                    const controller = new AbortController();
                                    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

                                    const response = await fetch(deviceTasksUrl, {
                                        method: 'POST',
                                        headers: {
                                            'Content-Type': 'application/json',
                                            'Accept': 'application/json'
                                        },
                                        body: JSON.stringify(taskData),
                                        signal: controller.signal
                                    });

                                    clearTimeout(timeoutId);

                                    if (response.ok) {
                                        summonCount += virtualParams.length;
                                    } else {
                                        failedCount += virtualParams.length;
                                    }
                                } catch (error) {
                                    console.error('Error summoning VirtualParameters:', error);
                                    failedCount += virtualParams.length;
                                }
                            }

                            // Small delay before next batch
                            await new Promise(resolve => setTimeout(resolve, 100));

                            // Batch summon regular parameters if any
                            if (regularParams.length > 0) {
                                try {
                                    const taskData = {
                                        name: 'getParameterValues',
                                        parameterNames: regularParams
                                    };

                                    const controller = new AbortController();
                                    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

                                    const response = await fetch(deviceTasksUrl, {
                                        method: 'POST',
                                        headers: {
                                            'Content-Type': 'application/json',
                                        'Accept': 'application/json'
                                        },
                                        body: JSON.stringify(taskData),
                                        signal: controller.signal
                                    });

                                    clearTimeout(timeoutId);

                                    if (response.ok) {
                                        summonCount += regularParams.length;
                                    } else {
                                        failedCount += regularParams.length;
                                    }
                                } catch (error) {
                                    console.error('Error summoning regular parameters:', error);
                                    failedCount += regularParams.length;
                                }
                            }

                            db.close();

                            // Check if summon was successful
                            const success = summonCount > 0;

                            resolve({
                                success: success,
                                summoned: summonCount,
                                failed: failedCount,
                                message: success ?
                                    `Successfully summoned ${summonCount} parameters${failedCount > 0 ? `, ${failedCount} failed` : ''}` :
                                    'Failed to summon any parameters'
                            });

                        } catch (error) {
                            db.close();
                            console.error('Error summoning device:', error);
                            resolve({
                                success: false,
                                summoned: 0,
                                failed: parametersToSummon.length,
                                message: `Error summoning device: ${error.message}`
                            });
                        }
                    }
                );
            });
        } catch (error) {
            console.error('Critical error in summonDevice:', error);
            return {
                success: false,
                summoned: 0,
                failed: 0,
                message: 'Critical error occurred during device summon operation'
            };
        }
    }

    // Handle reboot confirmation
    async handleRebootConfirm(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('reboot_confirm_', '');

        const keyboard = {
            inline_keyboard: [
                [
                    { text: '✅ Yes, Reboot', callback_data: `reboot_execute_${deviceId}` },
                    { text: '❌ Cancel', callback_data: `detail_${deviceId.substring(0, 100)}` }
                ]
            ]
        };

        await this.bot.sendMessage(
            chatId,
            '🔄 *Reboot Device*\n\nAre you sure you want to reboot this device?\n\n⚠️ This will temporarily disconnect the device from the network.',
            {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            }
        );

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle reboot execution
    async handleRebootExecute(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('reboot_execute_', '');

        try {
            await this.bot.sendMessage(chatId, '🔄 *Rebooting Device...*\n\nPlease wait while the device reboots.', { parse_mode: 'Markdown' });

            // Call the reboot device function
            const rebootRouter = await import('../reboot-device.js');
            
            // Create proper mock Express objects
            let responseData = null;
            let responseStatus = 200;
            let responseSent = false;
            
            const mockReq = {
                body: { deviceId },
                method: 'POST',
                url: '/'
            };
            
            const mockRes = {
                status: (code) => {
                    responseStatus = code;
                    return {
                        json: (data) => {
                            if (!responseSent) {
                                responseData = data;
                                responseSent = true;
                            }
                        }
                    };
                },
                json: (data) => {
                    if (!responseSent) {
                        responseData = data;
                        responseSent = true;
                    }
                }
            };
            
            // Call the router and wait for response
            await new Promise((resolve, reject) => {
                const next = (err) => {
                    if (err) reject(err);
                    else resolve();
                };
                
                // Set a timeout to resolve if response takes too long
                const timeout = setTimeout(() => {
                    resolve(); // Resolve anyway after timeout
                }, 10000); // 10 second timeout
                
                try {
                    rebootRouter.default(mockReq, mockRes, next);
                    
                    // Check periodically if response was sent
                    const checkResponse = () => {
                        if (responseSent) {
                            clearTimeout(timeout);
                            resolve();
                        } else {
                            setTimeout(checkResponse, 100);
                        }
                    };
                    checkResponse();
                    
                } catch (error) {
                    clearTimeout(timeout);
                    reject(error);
                }
            });
            
            const result = responseData || { success: false, message: 'Unknown error' };

            if (result.success) {
                await this.bot.sendMessage(
                    chatId,
                    '✅ *Device Reboot Initiated*\n\nThe device has been instructed to reboot.\n\n⏱️ This may take 1-2 minutes to complete.',
                    { parse_mode: 'Markdown' }
                );
            } else {
                await this.bot.sendMessage(
                    chatId,
                    `❌ *Reboot Failed*\n\n${result.message || 'Unknown error occurred'}`,
                    { parse_mode: 'Markdown' }
                );
            }

        } catch (error) {
            console.error('Error executing reboot:', error);
            await this.bot.sendMessage(
                chatId,
                '❌ *Reboot Error*\n\nAn error occurred while trying to reboot the device.',
                { parse_mode: 'Markdown' }
            );
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle tags menu
    async handleTagsMenu(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('tags_menu_', '');

        await this.showTagsMenu(chatId, deviceId);
        await this.safeAnswerCallbackQuery(query.id);
    }

    // Show tags menu (reusable function)
    async showTagsMenu(chatId, deviceId) {
        try {
            // Get current device details to show existing tags
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);
            
            let tagsText = 'No tags assigned';
            if (deviceDetails && deviceDetails.tags && deviceDetails.tags.length > 0) {
                tagsText = deviceDetails.tags.join(', ');
            }

            const keyboard = {
                inline_keyboard: [
                    [
                        { text: '➕ Add Tag', callback_data: `add_tag_${deviceId}` },
                        { text: '➖ Remove Tag', callback_data: `remove_tag_${deviceId}` }
                    ],
                    [
                        { text: '⬅️ Back to Device', callback_data: `detail_${deviceId}` }
                    ]
                ]
            };

            await this.bot.sendMessage(
                chatId,
                `🏷️ *Device Tags Management*\n\n**Device ID:** ${deviceId}\n**Current Tags:** ${tagsText}\n\nSelect an action:`,
                {
                    parse_mode: 'Markdown',
                    reply_markup: keyboard
                }
            );

        } catch (error) {
            console.error('Error showing tags menu:', error);
            await this.bot.sendMessage(
                chatId,
                '❌ *Tags Menu Error*\n\nFailed to load tags management menu.',
                { parse_mode: 'Markdown' }
            );
        }
    }

    // Handle add tag
    async handleAddTag(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('add_tag_', '');

        // Set expectation for tag input
        this.expectingTagInput = this.expectingTagInput || new Map();
        this.expectingTagInput.set(chatId, { 
            deviceId, 
            action: 'add',
            timestamp: Date.now() 
        });

        const keyboard = {
            inline_keyboard: [
                [{ text: '❌ Cancel', callback_data: `tags_menu_${deviceId}` }]
            ]
        };

        await this.bot.sendMessage(
            chatId,
            '🏷️ *Add Tag*\n\nEnter the tag name to add to this device:',
            {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            }
        );

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle remove tag
    async handleRemoveTag(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('remove_tag_', '');

        try {
            // Get current device details to show available tags for removal
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);
            
            if (!deviceDetails || !deviceDetails.tags || deviceDetails.tags.length === 0) {
                await this.bot.sendMessage(
                    chatId,
                    '❌ *No Tags to Remove*\n\nThis device has no tags assigned.',
                    { parse_mode: 'Markdown' }
                );
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            const keyboard = {
                inline_keyboard: deviceDetails.tags.map(tag => [{
                    text: `🗑️ ${tag}`,
                    callback_data: `remove_tag_confirm_${deviceId}_${encodeURIComponent(tag)}`
                }]).concat([[
                    { text: '⬅️ Back to Tags Menu', callback_data: `tags_menu_${deviceId}` }
                ]])
            };

            await this.bot.sendMessage(
                chatId,
                `🏷️ *Remove Tag*\n\n**Device ID:** ${deviceId}\n\nSelect a tag to remove:`,
                {
                    parse_mode: 'Markdown',
                    reply_markup: keyboard
                }
            );

        } catch (error) {
            console.error('Error showing remove tag menu:', error);
            await this.bot.sendMessage(
                chatId,
                '❌ *Remove Tag Error*\n\nFailed to load remove tag menu.',
                { parse_mode: 'Markdown' }
            );
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle remove tag confirmation
    async handleRemoveTagConfirm(query) {
        const chatId = query.message.chat.id;
        const data = query.data.replace('remove_tag_confirm_', '');
        const [encodedDeviceId, encodedTag] = data.split('_');
        const deviceId = encodedDeviceId;
        const tag = decodeURIComponent(encodedTag);


        let progressMessage = null;
        let successMessage = null;

        try {
            progressMessage = await this.bot.sendMessage(chatId, `🗑️ *Removing Tag...*\n\nRemoving tag "${tag}" from device.`, { parse_mode: 'Markdown' });

            // Call GenieACS API directly to avoid double encoding issues
            const result = await this.removeTagDirectly(deviceId, tag);

            if (result.success) {
                successMessage = await this.bot.sendMessage(
                    chatId,
                    `✅ *Tag Removed*\n\nTag "${tag}" has been successfully removed from device ${deviceId}.`,
                    { parse_mode: 'Markdown' }
                );

                // Progressive message deletion from bottom to top
                setTimeout(async () => {
                    try {
                        // Delete success message first
                        if (successMessage) {
                            await this.bot.deleteMessage(chatId, successMessage.message_id);
                        }
                    } catch (error) {
                        console.error('Error deleting success message:', error);
                    }
                }, 2000);

                setTimeout(async () => {
                    try {
                        // Delete progress message
                        if (progressMessage) {
                            await this.bot.deleteMessage(chatId, progressMessage.message_id);
                        }
                    } catch (error) {
                        console.error('Error deleting progress message:', error);
                    }
                }, 4000);

                setTimeout(async () => {
                    try {
                        // Show tags menu
                        await this.showTagsMenu(chatId, deviceId);
                    } catch (error) {
                        console.error('Error showing tags menu:', error);
                    }
                }, 6000);

            } else {
                await this.bot.sendMessage(
                    chatId,
                    `❌ *Remove Tag Failed*\n\n${result.message || 'Unknown error occurred'}`,
                    { parse_mode: 'Markdown' }
                );
            }

        } catch (error) {
            console.error('Error removing tag:', error);
            
            await this.bot.sendMessage(
                chatId,
                '❌ *Remove Tag Error*\n\nAn error occurred while trying to remove the tag.',
                { parse_mode: 'Markdown' }
            );
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle add tag execution
    async handleAddTagExecute(chatId, deviceId, tagName) {
        let progressMessage = null;
        let successMessage = null;


        try {
            progressMessage = await this.bot.sendMessage(chatId, `🏷️ *Adding Tag...*\n\nAdding tag "${tagName}" to device.`, { parse_mode: 'Markdown' });

            // Call GenieACS API directly to avoid double encoding issues
            const result = await this.addTagDirectly(deviceId, tagName);

            if (result.success) {
                successMessage = await this.bot.sendMessage(
                    chatId,
                    `✅ *Tag Added*\n\nTag "${tagName}" has been successfully added to device ${deviceId}.`,
                    { parse_mode: 'Markdown' }
                );

                // Progressive message deletion from bottom to top
                setTimeout(async () => {
                    try {
                        // Delete success message first
                        if (successMessage) {
                            await this.bot.deleteMessage(chatId, successMessage.message_id);
                        }
                    } catch (error) {
                        console.error('Error deleting success message:', error);
                    }
                }, 2000);

                setTimeout(async () => {
                    try {
                        // Delete progress message
                        if (progressMessage) {
                            await this.bot.deleteMessage(chatId, progressMessage.message_id);
                        }
                    } catch (error) {
                        console.error('Error deleting progress message:', error);
                    }
                }, 4000);

                setTimeout(async () => {
                    try {
                        // Show tags menu
                        await this.showTagsMenu(chatId, deviceId);
                    } catch (error) {
                        console.error('Error showing tags menu:', error);
                    }
                }, 6000);

            } else {
                await this.bot.sendMessage(
                    chatId,
                    `❌ *Add Tag Failed*\n\n${result.message || 'Unknown error occurred'}`,
                    { parse_mode: 'Markdown' }
                );
            }

        } catch (error) {
            console.error('Error adding tag:', error);
            
            await this.bot.sendMessage(
                chatId,
                '❌ *Add Tag Error*\n\nAn error occurred while trying to add the tag.',
                { parse_mode: 'Markdown' }
            );
        }
    }

    // Add tag directly to GenieACS API
    async addTagDirectly(deviceId, tagName) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise((resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        resolve({ success: false, message: 'Database error: ' + err.message });
                        return;
                    }

                    if (!row) {
                        db.close();
                        resolve({ success: false, message: 'GenieACS URL not configured' });
                        return;
                    }

                    const baseUrl = row.value;
                    db.close();
                    
                    // Try different deviceId formats due to GenieACS encoding requirements
                    const deviceFormats = [
                        deviceId, // Original format
                        encodeURIComponent(deviceId), // Double encode
                        decodeURIComponent(deviceId), // Decoded format
                        encodeURIComponent(decodeURIComponent(deviceId)) // Decode then encode
                    ];
                    
                    let success = false;
                    let lastError = '';
                    
                    for (const deviceFormat of deviceFormats) {
                        const apiUrl = `${baseUrl}/${deviceFormat}/tags/${encodeURIComponent(tagName)}`;
                        
                        try {
                            const response = await fetch(apiUrl, {
                                method: 'POST',
                                headers: {
                                    'Accept': 'application/json',
                                    'Content-Type': 'application/json'
                                }
                            });
                            
                            if (response.ok) {
                                success = true;
                                resolve({
                                    success: true,
                                    message: `Tag "${tagName}" added to device ${deviceId}`
                                });
                                break;
                            } else {
                                // Tag add failed for this format
                                lastError = `${response.status} ${response.statusText}`;
                            }
                        } catch (fetchError) {
                            // Network error while adding tag
                            lastError = fetchError.message;
                        }
                    }
                    
                    if (!success) {
                        console.error('BotAddTag: All formats failed. Last error:', lastError);
                        resolve({
                            success: false,
                            message: `Failed to add tag after trying multiple formats. Last error: ${lastError}`
                        });
                    }
                });
            });
        } catch (error) {
            console.error('BotAddTag: Critical error:', error);
            return {
                success: false,
                message: 'Critical error: ' + error.message
            };
        }
    }

    // Remove tag directly from GenieACS API
    async removeTagDirectly(deviceId, tagName) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise((resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        resolve({ success: false, message: 'Database error: ' + err.message });
                        return;
                    }

                    if (!row) {
                        db.close();
                        resolve({ success: false, message: 'GenieACS URL not configured' });
                        return;
                    }

                    const baseUrl = row.value;
                    db.close();
                    
                    // Try different deviceId formats due to GenieACS encoding requirements
                    const deviceFormats = [
                        deviceId, // Original format
                        encodeURIComponent(deviceId), // Double encode
                        decodeURIComponent(deviceId), // Decoded format
                        encodeURIComponent(decodeURIComponent(deviceId)) // Decode then encode
                    ];
                    
                    let success = false;
                    let lastError = '';
                    
                    for (const deviceFormat of deviceFormats) {
                        const apiUrl = `${baseUrl}/${deviceFormat}/tags/${encodeURIComponent(tagName)}`;
                        
                        try {
                            const response = await fetch(apiUrl, {
                                method: 'DELETE',
                                headers: {
                                    'Accept': 'application/json',
                                    'Content-Type': 'application/json'
                                }
                            });
                            
                            if (response.ok) {
                                success = true;
                                resolve({
                                    success: true,
                                    message: `Tag "${tagName}" removed from device ${deviceId}`
                                });
                                break;
                            } else {
                                // Tag remove failed for this format
                                lastError = `${response.status} ${response.statusText}`;
                            }
                        } catch (fetchError) {
                            // Network error while removing tag
                            lastError = fetchError.message;
                        }
                    }
                    
                    if (!success) {
                        console.error('BotRemoveTag: All formats failed. Last error:', lastError);
                        resolve({
                            success: false,
                            message: `Failed to remove tag after trying multiple formats. Last error: ${lastError}`
                        });
                    }
                });
            });
        } catch (error) {
            console.error('BotRemoveTag: Critical error:', error);
            return {
                success: false,
                message: 'Critical error: ' + error.message
            };
        }
    }

    // Convert wifiInfo object to array
    wifiInfoToArray(wifiInfo) {
        if (!wifiInfo || typeof wifiInfo !== 'object') return [];

        return Object.entries(wifiInfo).map(([key, wifi]) => ({
            index: key.replace('wlan', ''),
            ...wifi
        }));
    }

    // Check if a WAN connection is TR-069 management connection
    isTR069Connection(connectionData) {
        if (!connectionData) return false;

        // Try to detect vendor-specific service list
        const serviceList = connectionData.serviceList?.value ||
                           connectionData['X_CT-COM_ServiceList']?.value ||
                           connectionData['X_HW_SERVICELIST']?.value ||
                           connectionData['X_HW_ServiceList']?.value ||
                           connectionData['X_FH_ServiceList']?.value ||
                           connectionData['X_ZTE-COM_ServiceList']?.value ||
                           connectionData['X_D0542D_ServiceList']?.value ||
                           connectionData['X_ALU-COM_ServiceList']?.value || '';

        // Use the same logic as delete-wan.js
        const normalized = serviceList.toUpperCase().trim();

        // Direct TR-069 indicators
        if (normalized.includes('TR069') || normalized.includes('TR-069')) {
            return true;
        }

        // INTERNET_TR069 format
        if (normalized.includes('INTERNET_TR069')) {
            return true;
        }

        return false;
    }

    // Get all vendor configurations from database
    async getVendorConfigurations() {
        const sqlite3 = await import('sqlite3');
        const path = await import('path');
        const { fileURLToPath } = await import('url');

        const __filename = fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        const dbPath = path.join(__dirname, '..', 'database.sqlite');

        return new Promise((resolve, reject) => {
            const db = new sqlite3.default.Database(dbPath);
            db.all('SELECT * FROM vendors WHERE enabled = 1 ORDER BY priority DESC', [], (err, rows) => {
                db.close();
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    // Summon WAN parameters specifically
    async summonWAN(deviceId) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise(async (resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        reject(new Error('Database error'));
                        return;
                    }

                    if (!row) {
                        db.close();
                        reject(new Error('GenieACS URL not configured'));
                        return;
                    }

                    const baseUrl = row.value;

                    try {
                        // Get vendor configurations from database
                        const vendorConfigurations = await this.getVendorConfigurations();

                        // Try to detect vendor for this device
                        let detectedVendorPrefix = null;
                        try {
                            const { checkWANDevice } = await import('../check-wan.js');
                            const wanInfo = await checkWANDevice(deviceId);
                            if (wanInfo && wanInfo.parameterPrefix) {
                                detectedVendorPrefix = wanInfo.parameterPrefix;
                            }
                        } catch (error) {
                        }

                        // Filter vendor configurations based on detected prefix
                        const relevantVendors = detectedVendorPrefix
                            ? vendorConfigurations.filter(v => v.parameter_prefix === detectedVendorPrefix)
                            : vendorConfigurations;

                        // Clean up vendor configurations
                        relevantVendors.forEach(vendor => {
                            if (!vendor.parameter_prefix) return;

                            const prefix = vendor.parameter_prefix;

                            // Fix path definitions
                            if (vendor.vlan_id_path && vendor.vlan_id_path.startsWith(`${prefix}_`)) {
                                vendor.vlan_id_path = vendor.vlan_id_path.substring(prefix.length + 1);
                            }
                            if (vendor.service_list_path && vendor.service_list_path.startsWith(`${prefix}_`)) {
                                vendor.service_list_path = vendor.service_list_path.substring(prefix.length + 1);
                            }
                            if (vendor.lan_binding_path && vendor.lan_binding_path.startsWith(`${prefix}_`)) {
                                vendor.lan_binding_path = vendor.lan_binding_path.substring(prefix.length + 1);
                            }
                        });

                        const summonsToSend = [];
                        const timestamp = Date.now();

                        // Standard WAN parameters (always include these)
                        const standardWanParams = [
                            // WAN IP Connection
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.Enable', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.ConnectionStatus', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.ExternalIPAddress', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.SubnetMask', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.DefaultGateway', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.DNSServers', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.ConnectionType', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.Name', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.NATEnabled', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.AddressingType', timestamp },

                            // WAN PPP Connection
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Enable', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.ConnectionStatus', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.ExternalIPAddress', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Username', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.DNSServers', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.ConnectionType', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.Name', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.NATEnabled', timestamp },
                            { name: 'InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.LastConnectionError', timestamp }
                        ];

                        summonsToSend.push(...standardWanParams);

                        // Add vendor-specific parameters for each relevant vendor
                        relevantVendors.forEach(vendor => {
                            if (!vendor.parameter_prefix) return;

                            const prefix = vendor.parameter_prefix;

                            // Add vendor-specific WAN IP Connection parameters
                            if (vendor.vlan_id_path) {
                                const paramPath = vendor.vlan_id_path.startsWith(`${prefix}_`)
                                    ? vendor.vlan_id_path
                                    : `${prefix}_${vendor.vlan_id_path}`;

                                if (prefix === 'X_CT-COM') {
                                    summonsToSend.push({
                                        name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.${paramPath}`,
                                        timestamp
                                    });
                                } else {
                                    summonsToSend.push({
                                        name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.${paramPath}`,
                                        timestamp
                                    });
                                }
                            }

                            if (vendor.service_list_path) {
                                const serviceListPath = vendor.service_list_path.startsWith(`${prefix}_`)
                                    ? vendor.service_list_path
                                    : `${prefix}_${vendor.service_list_path}`;

                                summonsToSend.push({
                                    name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.${serviceListPath}`,
                                    timestamp
                                });
                            }

                            if (vendor.lan_binding_path) {
                                const lanBindingPath = vendor.lan_binding_path.startsWith(`${prefix}_`)
                                    ? vendor.lan_binding_path
                                    : `${prefix}_${vendor.lan_binding_path}`;

                                summonsToSend.push({
                                    name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANIPConnection.*.${lanBindingPath}`,
                                    timestamp
                                });
                            }

                            // Add vendor-specific WAN PPP Connection parameters
                            if (vendor.vlan_id_path) {
                                const pppVlanPath = vendor.vlan_id_path.startsWith(`${prefix}_`)
                                    ? vendor.vlan_id_path
                                    : `${prefix}_${vendor.vlan_id_path}`;

                                if (prefix === 'X_CT-COM') {
                                    summonsToSend.push({
                                        name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.${pppVlanPath}`,
                                        timestamp
                                    });
                                } else {
                                    summonsToSend.push({
                                        name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.${pppVlanPath}`,
                                        timestamp
                                    });
                                }
                            }

                            if (vendor.service_list_path) {
                                const pppServicePath = vendor.service_list_path.startsWith(`${prefix}_`)
                                    ? vendor.service_list_path
                                    : `${prefix}_${vendor.service_list_path}`;

                                summonsToSend.push({
                                    name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.${pppServicePath}`,
                                    timestamp
                                });
                            }

                            if (vendor.lan_binding_path) {
                                const pppLanPath = vendor.lan_binding_path.startsWith(`${prefix}_`)
                                    ? vendor.lan_binding_path
                                    : `${prefix}_${vendor.lan_binding_path}`;

                                summonsToSend.push({
                                    name: `InternetGatewayDevice.WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*.${pppLanPath}`,
                                    timestamp
                                });
                            }
                        });

                        // Hardcoded ZTE Port Binding
                        const hasZTEVendor = relevantVendors.some(vendor => vendor.parameter_prefix === 'X_ZTE-COM');
                        if (hasZTEVendor || !detectedVendorPrefix) {
                            summonsToSend.push({
                                name: 'InternetGatewayDevice.X_ZTE-COM_PortBinding',
                                timestamp
                            });
                        }

                        // Remove duplicates
                        const uniqueParameters = [...new Set(summonsToSend.map(s => s.name))];
                        const uniqueSummons = uniqueParameters.map(name => ({
                            name,
                            timestamp
                        }));

                        // GenieACS device-specific tasks endpoint
                        const deviceTasksUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?connection_request`;

                        let summonCount = 0;
                        let failedCount = 0;

                        // Batch summon WAN parameters
                        if (uniqueSummons.length > 0) {
                            try {
                                const taskData = {
                                    name: 'getParameterValues',
                                    parameterNames: uniqueSummons.map(s => s.name)
                                };

                                const controller = new AbortController();
                                const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

                                const response = await fetch(deviceTasksUrl, {
                                    method: 'POST',
                                    headers: {
                                        'Content-Type': 'application/json',
                                        'Accept': 'application/json'
                                    },
                                    body: JSON.stringify(taskData),
                                    signal: controller.signal
                                });

                                clearTimeout(timeoutId);

                                if (response.ok) {
                                    summonCount = uniqueSummons.length;
                                } else {
                                    failedCount = uniqueSummons.length;
                                }
                            } catch (error) {
                                console.error('Error summoning WAN parameters:', error);
                                failedCount = uniqueSummons.length;
                            }
                        }

                        db.close();

                        // Check if summon was successful
                        const success = summonCount > 0;

                        resolve({
                            success: success,
                            summoned: summonCount,
                            failed: failedCount,
                            message: success ? `Successfully summoned ${summonCount} WAN parameters` : 'Failed to summon WAN parameters'
                        });

                    } catch (error) {
                        db.close();
                        reject(error);
                    }
                });
            });
        } catch (error) {
            console.error('Critical error in summonWAN:', error);
            return {
                success: false,
                summoned: 0,
                failed: 0,
                message: 'Critical error occurred during WAN summon operation'
            };
        }
    }

    // Summon WiFi parameters specifically
    async summonWiFi(deviceId) {
        try {
            const sqlite3 = await import('sqlite3');
            const path = await import('path');
            const { fileURLToPath } = await import('url');

            const __filename = fileURLToPath(import.meta.url);
            const __dirname = path.dirname(__filename);
            const dbPath = path.join(__dirname, '..', 'database.sqlite');

            return new Promise(async (resolve, reject) => {
                const db = new sqlite3.default.Database(dbPath);

                // Get GenieACS URL from database
                db.get('SELECT value FROM settings WHERE key = ?', ['genieAcsUrl'], async (err, row) => {
                    if (err) {
                        db.close();
                        reject(new Error('Database error'));
                        return;
                    }

                    if (!row) {
                        db.close();
                        reject(new Error('GenieACS URL not configured'));
                        return;
                    }

                    const baseUrl = row.value;

                    try {
                        // Get max WiFi config from settings
                        db.get('SELECT value FROM settings WHERE key = ?', ['maxWifiConfig'], async (err, wifiRow) => {
                            if (err) {
                                db.close();
                                reject(new Error('Database error'));
                                return;
                            }

                            const maxWifiConfig = wifiRow ? parseInt(wifiRow.value) : 8;
                            const summonsToSend = [];
                            const timestamp = Date.now();

                            // WiFi Configuration parameters (1-8)
                            for (let i = 1; i <= maxWifiConfig; i++) {
                                summonsToSend.push(
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.Enable`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.SSID`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.BeaconType`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.TotalAssociations`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.Channel`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.KeyPassphrase`, timestamp },
                                    { name: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}.PreSharedKey.1.KeyPassphrase`, timestamp }
                                );
                            }

                            // WiFi Clients
                            summonsToSend.push(
                                { name: 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.*.AssociatedDevice.*', timestamp }
                            );

                            // GenieACS device-specific tasks endpoint
                            const deviceTasksUrl = `${baseUrl}/${encodeURIComponent(deviceId)}/tasks?connection_request`;

                            let summonCount = 0;
                            let failedCount = 0;

                            // Batch summon WiFi parameters
                            if (summonsToSend.length > 0) {
                                try {
                                    const taskData = {
                                        name: 'getParameterValues',
                                        parameterNames: summonsToSend.map(s => s.name)
                                    };

                                    const controller = new AbortController();
                                    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 second timeout

                                    const response = await fetch(deviceTasksUrl, {
                                        method: 'POST',
                                        headers: {
                                            'Content-Type': 'application/json',
                                            'Accept': 'application/json'
                                        },
                                        body: JSON.stringify(taskData),
                                        signal: controller.signal
                                    });

                                    clearTimeout(timeoutId);

                                    if (response.ok) {
                                        summonCount = summonsToSend.length;
                                    } else {
                                        failedCount = summonsToSend.length;
                                    }
                                } catch (error) {
                                    console.error('Error summoning WiFi parameters:', error);
                                    failedCount = summonsToSend.length;
                                }
                            }

                            db.close();

                            // Check if summon was successful
                            const success = summonCount > 0;

                            resolve({
                                success: success,
                                summoned: summonCount,
                                failed: failedCount,
                                message: success ? `Successfully summoned ${summonCount} WiFi parameters` : 'Failed to summon WiFi parameters'
                            });

                        });
                    } catch (error) {
                        db.close();
                        reject(error);
                    }
                });
            });
        } catch (error) {
            console.error('Critical error in summonWiFi:', error);
            return {
                success: false,
                summoned: 0,
                failed: 0,
                message: 'Critical error occurred during WiFi summon operation'
            };
        }
    }

    // Handle summon WiFi callback
    async handleSummonWiFi(query) {
        const deviceId = query.data.replace('summon_wifi_', '');
        const chatId = query.from.id;

        await this.safeAnswerCallbackQuery(query.id);

        let loadingMsg = null;

        try {
            // Show processing message
            loadingMsg = await this.bot.sendMessage(chatId, '🔄 Summoning WiFi parameters...', {
                reply_markup: {
                    inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_summon' }]]
                }
            });

            const result = await this.summonWiFi(deviceId);

            if (result.success) {
                // Show success message
                const successMsg = await this.bot.sendMessage(chatId,
                    `✅ *WiFi Parameters Summoned Successfully!*\n\n📊 *Summary:*\n• Parameters summoned: ${result.summoned}\n• Failed: ${result.failed}\n\nWiFi parameters have been refreshed. You can now view the updated SSID menu.`,
                    {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '📋 View SSID Menu', callback_data: `ssid_menu_${deviceId}` }]]
                        }
                    }
                );

                // Delete success message after 3 seconds, then show SSID menu and delete loading
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, successMsg.message_id);
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                        // Show SSID menu again
                        await this.handleSSIDMenu({ message: { chat: { id: chatId } }, data: `ssid_menu_${deviceId}`, id: null });
                    } catch (error) {
                        console.error('Error showing SSID menu after summon:', error);
                    }
                }, 3000);

            } else {
                // Show error message
                const errorMsg = await this.bot.sendMessage(chatId,
                    `❌ *Failed to Summon WiFi Parameters*\n\n${result.message || 'Unknown error occurred'}\n\nPlease try again or contact support.`,
                    {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '🔄 Try Again', callback_data: `summon_wifi_${deviceId}` }]]
                        }
                    }
                );

                // Delete error message after 5 seconds
                setTimeout(() => {
                    this.bot.deleteMessage(chatId, errorMsg.message_id).catch(() => {});
                    this.bot.deleteMessage(chatId, loadingMsg.message_id).catch(() => {});
                }, 5000);
            }
        } catch (error) {
            console.error('Error in handleSummonWiFi:', error);

            // Clean up loading message if it exists
            if (loadingMsg) {
                this.bot.deleteMessage(chatId, loadingMsg.message_id).catch(() => {});
            }

            await this.bot.sendMessage(chatId, '❌ Error occurred during WiFi summon operation');
        }
    }

    // WAN Management Handlers
    async handleAddWANPPP(query) {
        const deviceId = query.data.replace('wan_add_ppp_', '');
        const chatId = query.from.id;

        // Set WAN edit context for PPP
        this.editWANContext = {
            chatId: chatId,
            deviceId: deviceId,
            type: 'ppp',
            step: 'vlan',
            data: {
                vlan: null,
                username: null,
                password: null,
                bindings: {
                    lan1: false, lan2: false, lan3: false, lan4: false,
                    ssid1: false, ssid2: false, ssid3: false, ssid4: false,
                    ssid5: false, ssid6: false, ssid7: false, ssid8: false
                }
            }
        };

        await this.safeAnswerCallbackQuery(query.id);
        await this.bot.sendMessage(chatId, '➕ *Add WAN PPP Connection*\n\nStep 1/4: Enter VLAN ID\n\nPlease enter the VLAN ID for the PPP connection (0-4094, 0 for untagged):', {
            parse_mode: 'Markdown',
            reply_markup: {
                inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_wan' }]]
            }
        });
    }

    async handleAddWANBridge(query) {
        const deviceId = query.data.replace('wan_add_bridge_', '');
        const chatId = query.from.id;

        // Set WAN edit context for Bridge
        this.editWANContext = {
            chatId: chatId,
            deviceId: deviceId,
            type: 'bridge',
            step: 'vlan',
            data: {
                vlan: null,
                bindings: {
                    lan1: false, lan2: false, lan3: false, lan4: false,
                    ssid1: false, ssid2: false, ssid3: false, ssid4: false,
                    ssid5: false, ssid6: false, ssid7: false, ssid8: false
                }
            }
        };

        await this.safeAnswerCallbackQuery(query.id);
        await this.bot.sendMessage(chatId, '➕ *Add WAN Bridge Connection*\n\nStep 1/2: Enter VLAN ID\n\nPlease enter the VLAN ID for the Bridge connection (0-4094, 0 for untagged):', {
            parse_mode: 'Markdown',
            reply_markup: {
                inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_wan' }]]
            }
        });
    }

    async handleWANEditInput(msg) {
        const chatId = msg.chat.id;
        const text = msg.text;

        if (!this.editWANContext || this.editWANContext.chatId !== chatId) {
            return;
        }

        const context = this.editWANContext;

        if (context.step === 'vlan') {
            // Validate VLAN ID (allow 0 for untagged)
            const vlanId = parseInt(text);
            if (isNaN(vlanId) || vlanId < 0 || vlanId > 4094) {
                await this.bot.sendMessage(chatId, '❌ Invalid VLAN ID. Please enter a number between 0 and 4094 (0 for untagged):');
                return;
            }

            context.data.vlan = vlanId;
            context.step = context.type === 'ppp' ? 'username' : 'bindings';

            if (context.type === 'ppp') {
                await this.bot.sendMessage(chatId, `➕ *Add WAN PPP Connection*\n\nStep 2/4: Enter Username\n\nVLAN: ${vlanId}\n\nPlease enter the PPP username:`, {
                    parse_mode: 'Markdown',
                    reply_markup: {
                        inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_wan' }]]
                    }
                });
            } else {
                // Bridge - go to bindings selection
                await this.bot.sendMessage(chatId, `➕ *Add WAN Bridge Connection*\n\nStep 2/2: Select Interface Bindings\n\nVLAN: ${vlanId}\n\nSelect which interfaces should be bound to this WAN connection:`, {
                    parse_mode: 'Markdown',
                    reply_markup: this.createBindingKeyboard(context.data.bindings)
                });
            }

        } else if (context.step === 'username' && context.type === 'ppp') {
            // Validate username
            if (!text || text.trim().length === 0) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Username*\n\nUsername cannot be empty. Please enter a valid PPP username:', { parse_mode: 'Markdown' });
                return;
            }
            if (text.length > 64) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Username*\n\nUsername must be 64 characters or less. Please try again:', { parse_mode: 'Markdown' });
                return;
            }
            // Allow flexible PPP username characters including spaces and common symbols
            if (!/^[\x20-\x7E]+$/.test(text)) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Username*\n\nUsername contains invalid characters. Please use printable ASCII characters only. Please try again:', { parse_mode: 'Markdown' });
                return;
            }

            context.data.username = text.trim();
            context.step = 'password';

            await this.bot.sendMessage(chatId, `➕ *Add WAN PPP Connection*\n\nStep 3/4: Enter Password\n\nVLAN: ${context.data.vlan}\nUsername: ${text}\n\nPlease enter the PPP password:`, {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_wan' }]]
                }
            });

        } else if (context.step === 'password' && context.type === 'ppp') {
            // Validate password
            if (!text || text.trim().length === 0) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Password*\n\nPassword cannot be empty. Please enter a valid PPP password:', { parse_mode: 'Markdown' });
                return;
            }
            if (text.length > 64) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Password*\n\nPassword must be 64 characters or less. Please try again:', { parse_mode: 'Markdown' });
                return;
            }
            // Allow flexible PPP password characters
            if (!/^[\x20-\x7E]+$/.test(text)) {
                await this.bot.sendMessage(chatId, '❌ *Invalid Password*\n\nPassword contains invalid characters. Please use printable ASCII characters only. Please try again:', { parse_mode: 'Markdown' });
                return;
            }

            context.data.password = text.trim();
            context.step = 'bindings';

            await this.bot.sendMessage(chatId, `➕ *Add WAN PPP Connection*\n\nStep 4/4: Select Interface Bindings\n\nVLAN: ${context.data.vlan}\nUsername: ${context.data.username}\nPassword: ${text}\n\nSelect which interfaces should be bound to this WAN connection:`, {
                parse_mode: 'Markdown',
                reply_markup: this.createBindingKeyboard(context.data.bindings)
            });
        }
    }

    async handleWANBindingToggle(query) {
        const interfaceName = query.data.replace('wan_bind_toggle_', '');
        const chatId = query.from.id;

        if (!this.editWANContext || this.editWANContext.chatId !== chatId) {
            await this.safeAnswerCallbackQuery(query.id);
            return;
        }

        const context = this.editWANContext;
        const bindings = context.data.bindings;

        // Toggle the binding
        bindings[interfaceName] = !bindings[interfaceName];

        await this.safeAnswerCallbackQuery(query.id);

        const stepInfo = context.type === 'ppp' ? '4/4' : '2/2';
        const credentials = context.type === 'ppp' ?
            `\nUsername: ${context.data.username}\nPassword: ${context.data.password}` : '';

        await this.bot.editMessageText(
            `➕ *Add WAN ${context.type.toUpperCase()} Connection*\n\nStep ${stepInfo}: Select Interface Bindings\n\nVLAN: ${context.data.vlan}${credentials}\n\nSelect which interfaces should be bound to this WAN connection:`,
            {
                chat_id: chatId,
                message_id: query.message.message_id,
                parse_mode: 'Markdown',
                reply_markup: this.createBindingKeyboard(bindings)
            }
        );
    }

    async handleWANBindingDone(query) {
        const chatId = query.from.id;

        if (!this.editWANContext || this.editWANContext.chatId !== chatId) {
            await this.safeAnswerCallbackQuery(query.id);
            return;
        }

        const context = this.editWANContext;
        const bindings = context.data.bindings;

        // Check if at least one binding is selected
        const hasBindings = Object.values(bindings).some(enabled => enabled);
        if (!hasBindings) {
            await this.safeAnswerCallbackQuery(query.id, { text: 'Please select at least one interface binding!' });
            return;
        }

        await this.safeAnswerCallbackQuery(query.id);

        const credentials = context.type === 'ppp' ?
            `\nUsername: ${context.data.username}\nPassword: ${context.data.password}` : '';

        const bindingList = Object.entries(bindings)
            .filter(([_, enabled]) => enabled)
            .map(([interfaceName, _]) => interfaceName.toUpperCase())
            .join(', ');

        await this.bot.editMessageText(
            `➕ *Add WAN ${context.type.toUpperCase()} Connection*\n\n✅ *Configuration Complete*\n\nVLAN: ${context.data.vlan}${credentials}\nBindings: ${bindingList}\n\nConfirm to create this WAN connection:`,
            {
                chat_id: chatId,
                message_id: query.message.message_id,
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [
                        [
                            { text: '✅ Confirm', callback_data: `confirm_wan_${context.type}` },
                            { text: '❌ Cancel', callback_data: 'cancel_wan' }
                        ]
                    ]
                }
            }
        );
    }

    async handleConfirmWANPPP(query) {
        const chatId = query.from.id;

        if (!this.editWANContext || this.editWANContext.chatId !== chatId || this.editWANContext.type !== 'ppp') {
            await this.safeAnswerCallbackQuery(query.id);
            return;
        }

        const context = this.editWANContext;
        const { deviceId, data } = context;

        await this.safeAnswerCallbackQuery(query.id);

        try {
            // Show processing message
            await this.bot.editMessageText('🔄 Creating WAN PPP connection...', {
                chat_id: chatId,
                message_id: query.message.message_id
            });

            // Use the wrapper function to add WAN PPP
            const result = await this.addWanPPP(deviceId, data);

            if (result.success) {
                await this.bot.editMessageText(
                    `✅ *WAN PPP Connection Created Successfully!*\n\n📋 *Details:*\n• VLAN: ${data.vlan}\n• Username: ${data.username}\n• Password: ${data.password}\n• Bindings: ${Object.entries(data.bindings).filter(([_, enabled]) => enabled).map(([name, _]) => name.toUpperCase()).join(', ')}\n\nThe WAN connection has been configured on the device.`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
            } else {
                await this.bot.editMessageText(
                    `❌ *Failed to Create WAN PPP Connection*\n\nError: ${result.error || result.message || 'Unknown error occurred'}\n\nPlease try again or contact support.`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
            }

        } catch (error) {
            console.error('Error creating WAN PPP connection:', error);
            await this.bot.editMessageText(
                `❌ *Error Creating WAN PPP Connection*\n\nAn unexpected error occurred: ${error.message}\n\nPlease try again or contact support.`,
                {
                    chat_id: chatId,
                    message_id: query.message.message_id,
                    parse_mode: 'Markdown',
                    reply_markup: {
                        inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                    }
                }
            );
        }

        // Clear context
        this.editWANContext = null;
    }

    async handleConfirmWANBridge(query) {
        const chatId = query.from.id;

        if (!this.editWANContext || this.editWANContext.chatId !== chatId || this.editWANContext.type !== 'bridge') {
            await this.safeAnswerCallbackQuery(query.id);
            return;
        }

        const context = this.editWANContext;
        const { deviceId, data } = context;

        await this.safeAnswerCallbackQuery(query.id);

        try {
            // Show processing message
            await this.bot.editMessageText('🔄 Creating WAN Bridge connection...', {
                chat_id: chatId,
                message_id: query.message.message_id
            });

            // Use the wrapper function to add WAN Bridge
            const result = await this.addWanBridge(deviceId, data);

            if (result.success) {
                await this.bot.editMessageText(
                    `✅ *WAN Bridge Connection Created Successfully!*\n\n📋 *Details:*\n• VLAN: ${data.vlan}\n• Bindings: ${Object.entries(data.bindings).filter(([_, enabled]) => enabled).map(([name, _]) => name.toUpperCase()).join(', ')}\n\nThe WAN connection has been configured on the device.`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
            } else {
                await this.bot.editMessageText(
                    `❌ *Failed to Create WAN Bridge Connection*\n\nError: ${result.error || result.message || 'Unknown error occurred'}\n\nPlease try again or contact support.`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
            }

        } catch (error) {
            console.error('Error creating WAN Bridge connection:', error);
            await this.bot.editMessageText(
                `❌ *Error Creating WAN Bridge Connection*\n\nAn unexpected error occurred: ${error.message}\n\nPlease try again or contact support.`,
                {
                    chat_id: chatId,
                    message_id: query.message.message_id,
                    parse_mode: 'Markdown',
                    reply_markup: {
                        inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                    }
                }
            );
        }

        // Clear context
        this.editWANContext = null;
    }

    async handleCancelWAN(query) {
        const chatId = query.from.id;

        await this.safeAnswerCallbackQuery(query.id);

        // Clear context
        this.editWANContext = null;

        await this.bot.sendMessage(chatId, '❌ WAN configuration cancelled.', {
            reply_markup: {
                inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'main_menu' }]]
            }
        });
    }

    // Handle delete WAN menu
    async handleDeleteWANMenu(query) {
        const chatId = query.message.chat.id;
        const deviceId = query.data.replace('wan_del_menu_', '');

        try {
            await this.bot.sendMessage(chatId, '⏳ Fetching WAN connections for deletion...');

            // Get device details
            const { getDetailDevice } = await import('../getdetaildevice.js');
            const deviceDetails = await getDetailDevice(deviceId);

            if (!deviceDetails) {
                await this.bot.sendMessage(chatId, `❌ *Device not found*`, { parse_mode: 'Markdown' });
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            // Check if there are any WAN connections
            const hasPPP = deviceDetails.wanConnections?.wanPPPConnections?.length > 0;
            const hasIP = deviceDetails.wanConnections?.wanIPConnections?.length > 0;

            if (!hasPPP && !hasIP) {
                await this.bot.sendMessage(chatId,
                    `🗑️ *Delete WAN Connection*\n\nDevice: \`${deviceDetails.deviceInfo.serialNumber}\`\n\n❌ *No WAN connections found*\n\nThis device has no WAN connections to delete.`,
                    {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
                await this.safeAnswerCallbackQuery(query.id);
                return;
            }

            let message = `🗑️ *Delete WAN Connection*\n\nDevice: \`${deviceDetails.deviceInfo.serialNumber}\`\n\nSelect a WAN connection to delete:\n\n`;

            const keyboard = {
                inline_keyboard: []
            };

            let connIndex = 0;
            const contextKey = `${chatId}_${deviceId}`;
            const deleteContext = { connections: [], timestamp: Date.now() };

            // Add PPP connections
            if (hasPPP) {
                message += `*PPP Connections:*\n`;
                deviceDetails.wanConnections.wanPPPConnections.forEach((conn, idx) => {
                    // Check TR069 first - skip if TR-069 connection
                    const service = conn.serviceList?.serviceList?.value || 'N/A';
                    const isTR069 = service.includes('TR069');

                    if (isTR069) {
                        return; // Skip TR-069 connections entirely
                    }

                    const statusIcon = this.getStatusIcon(conn);
                    const name = conn.name?.value || `PPP ${idx + 1}`;
                    const type = conn.connectionType?.value || 'N/A';
                    const username = conn.username?.value || 'N/A';
                    const ip = conn.externalIPAddress?.value || 'N/A';
                    const vlan = conn.vlanInfo?.value || 'N/A';
                    const nat = this.isWanValueEnabled(conn.natEnabled?.value) ? '✅' : '❌';
                    const bindings = this.formatWanBindings(conn);

                    message += `${statusIcon} \`${name}\`\n`;
                    message += `├ Service: \`${service}\`\n`;
                    message += `├ Type: \`${type}\`\n`;
                    message += `├ Username: \`${username}\`\n`;
                    if (!type.toLowerCase().includes('bridge')) {
                        message += `├ IP: \`${ip}\`\n`;
                    }
                    message += `├ VLAN: \`${vlan}\`\n`;
                    message += `├ NAT: ${nat}\n`;
                    message += `└ Bindings: \`${bindings}\`\n\n`;

                    // Store connection data in context
                    deleteContext.connections.push({
                        type: 'ppp',
                        index: idx,
                        path: conn.path,
                        name: name,
                        isTR069: false
                    });

                    // Add delete button
                    keyboard.inline_keyboard.push([{
                        text: `🗑️ Delete ${name}`,
                        callback_data: `wan_del_conn_${deviceId}_${connIndex}`
                    }]);

                    connIndex++;
                });
            }

            // Add IP connections
            if (hasIP) {
                if (hasPPP) message += `\n`; // Add spacing if PPP connections exist
                message += `*IP Connections:*\n`;
                deviceDetails.wanConnections.wanIPConnections.forEach((conn, idx) => {
                    // Check TR069 first - skip if TR-069 connection
                    const service = conn.serviceList?.serviceList?.value || 'N/A';
                    const isTR069 = service.includes('TR069');

                    if (isTR069) {
                        return; // Skip TR-069 connections entirely
                    }

                    const statusIcon = this.getStatusIcon(conn);
                    const name = conn.name?.value || `Bridge ${idx + 1}`;
                    const type = conn.connectionType?.value || 'N/A';
                    const vlan = conn.vlanInfo?.value || 'N/A';
                    const ip = conn.externalIPAddress?.value || 'N/A';
                    const nat = this.isWanValueEnabled(conn.natEnabled?.value) ? '✅' : '❌';
                    const bindings = this.formatWanBindings(conn);

                    message += `${statusIcon} \`${name}\`\n`;
                    message += `├ Service: \`${service}\`\n`;
                    message += `├ Type: \`${type}\`\n`;
                    message += `├ VLAN: \`${vlan}\`\n`;
                    if (!type.toLowerCase().includes('bridge')) {
                        message += `├ IP: \`${ip}\`\n`;
                    }
                    message += `└ Bindings: \`${bindings}\`\n\n`;

                    // Store connection data in context
                    deleteContext.connections.push({
                        type: 'ip',
                        index: idx,
                        path: conn.path,
                        name: name,
                        isTR069: false
                    });

                    // Add delete button
                    keyboard.inline_keyboard.push([{
                        text: `🗑️ Delete ${name}`,
                        callback_data: `wan_del_conn_${deviceId}_${connIndex}`
                    }]);

                    connIndex++;
                });
            }

            // Store context for this delete session
            this.deleteWANContext.set(contextKey, deleteContext);

            // Add back button
            keyboard.inline_keyboard.push([{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]);

            await this.bot.sendMessage(chatId, message, {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            });

        } catch (error) {
            console.error('Error handling delete WAN menu:', error);
            await this.bot.sendMessage(chatId, '❌ *Error fetching WAN connections*', { parse_mode: 'Markdown' });
        }

        await this.safeAnswerCallbackQuery(query.id);
    }

    // Handle delete WAN connection confirmation
    async handleDeleteWANConnection(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('wan_del_conn_', '').split('_');
        const deviceId = parts[0];
        const connIndex = parseInt(parts[1]);

        await this.safeAnswerCallbackQuery(query.id);

        // Get connection data from context
        const contextKey = `${chatId}_${deviceId}`;
        const deleteContext = this.deleteWANContext.get(contextKey);

        if (!deleteContext || !deleteContext.connections || !deleteContext.connections[connIndex]) {
            await this.bot.sendMessage(chatId, '❌ *Error: Connection data not found*\n\nPlease try selecting the connection again.', {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [[{ text: '⬅️ Back to Delete Menu', callback_data: `wan_del_menu_${deviceId}` }]]
                }
            });
            return;
        }

        const connData = deleteContext.connections[connIndex];

        const keyboard = {
            inline_keyboard: [
                [
                    { text: '✅ Yes, Delete', callback_data: `confirm_del_wan_${deviceId}_${connIndex}` },
                    { text: '❌ Cancel', callback_data: `wan_del_menu_${deviceId}` }
                ]
            ]
        };

        await this.bot.sendMessage(chatId,
            `🗑️ *Confirm Delete WAN Connection*\n\n` +
            `**Connection:** \`${connData.name}\`\n` +
            `**Type:** ${connData.type.toUpperCase()}\n` +
            `**Path:** \`${connData.path}\`\n\n` +
            `⚠️ **Warning:** This action cannot be undone!\n\n` +
            `Are you sure you want to delete this WAN connection?`,
            {
                parse_mode: 'Markdown',
                reply_markup: keyboard
            }
        );
    }

    // Handle confirm delete WAN connection
    async handleConfirmDeleteWAN(query) {
        const chatId = query.message.chat.id;
        const parts = query.data.replace('confirm_del_wan_', '').split('_');
        const deviceId = parts[0];
        const connIndex = parseInt(parts[1]);

        await this.safeAnswerCallbackQuery(query.id);

        // Get connection data from context
        const contextKey = `${chatId}_${deviceId}`;
        const deleteContext = this.deleteWANContext.get(contextKey);

        if (!deleteContext || !deleteContext.connections || !deleteContext.connections[connIndex]) {
            await this.bot.editMessageText('❌ *Error: Connection data not found*\n\nPlease try selecting the connection again.', {
                chat_id: chatId,
                message_id: query.message.message_id,
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [[{ text: '⬅️ Back to Delete Menu', callback_data: `wan_del_menu_${deviceId}` }]]
                }
            });
            return;
        }

        const connData = deleteContext.connections[connIndex];

        try {
            // Show processing message
            await this.bot.editMessageText('🔄 Deleting WAN connection...', {
                chat_id: chatId,
                message_id: query.message.message_id
            });

            // Call the delete WAN function
            const { deleteWanConnection } = await import('../delete-wan.js');
            const result = await deleteWanConnection(deviceId, connData.path, connData.name);

            if (result.success) {
                await this.bot.editMessageText(
                    `✅ *WAN Connection Deleted Successfully!*\n\n` +
                    `**Connection:** \`${connData.name}\`\n` +
                    `**Type:** ${connData.type.toUpperCase()}\n\n` +
                    `${result.message || 'WAN connection has been deleted from the device.'}`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );

                // Clean up context after successful deletion
                this.deleteWANContext.delete(contextKey);
            } else {
                await this.bot.editMessageText(
                    `❌ *Failed to Delete WAN Connection*\n\n` +
                    `**Connection:** \`${connData.name}\`\n\n` +
                    `Error: ${result.error || result.message || 'Unknown error occurred'}\n\n` +
                    `Please try again or contact support.`,
                    {
                        chat_id: chatId,
                        message_id: query.message.message_id,
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );
            }

        } catch (error) {
            console.error('Error deleting WAN connection:', error);
            await this.bot.editMessageText(
                `❌ *Error Deleting WAN Connection*\n\n` +
                `**Connection:** \`${connData.name}\`\n\n` +
                `An unexpected error occurred: ${error.message}\n\n` +
                `Please try again or contact support.`,
                {
                    chat_id: chatId,
                    message_id: query.message.message_id,
                    parse_mode: 'Markdown',
                    reply_markup: {
                        inline_keyboard: [[{ text: '⬅️ Back to WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                    }
                }
            );
        }
    }

    async handleSummonWAN(query) {
        const deviceId = query.data.replace('summon_wan_', '');
        const chatId = query.from.id;

        await this.safeAnswerCallbackQuery(query.id);

        let loadingMsg = null;

        try {
            // Show processing message
            loadingMsg = await this.bot.sendMessage(chatId, '🔄 Summoning WAN parameters...', {
                reply_markup: {
                    inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel_summon' }]]
                }
            });

            const result = await this.summonWAN(deviceId);

            if (result.success) {
                // Show success message
                const successMsg = await this.bot.sendMessage(chatId,
                    `✅ *WAN Parameters Summoned Successfully!*\n\n📊 *Summary:*\n• Parameters summoned: ${result.summoned}\n• Failed: ${result.failed}\n\nWAN parameters have been refreshed. You can now view the updated WAN menu.`,
                    {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '📋 View WAN Menu', callback_data: `wan_menu_${deviceId}` }]]
                        }
                    }
                );

                // Delete success message after 3 seconds, then show WAN menu and delete loading
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, successMsg.message_id);
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                        // Show WAN menu again
                        await this.handleWANMenu({ message: { chat: { id: chatId } }, data: `wan_menu_${deviceId}`, id: null });
                    } catch (error) {
                        console.error('Error showing WAN menu after summon:', error);
                    }
                }, 3000);

            } else {
                // Show error message
                const errorMsg = await this.bot.sendMessage(chatId,
                    `❌ *Failed to Summon WAN Parameters*\n\n${result.message || 'Unknown error occurred'}\n\nPlease try again or contact support.`,
                    {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [[{ text: '🔄 Try Again', callback_data: `summon_wan_${deviceId}` }]]
                        }
                    }
                );

                // Delete error message after 3 seconds, then show WAN menu and delete loading
                setTimeout(async () => {
                    try {
                        await this.bot.deleteMessage(chatId, errorMsg.message_id);
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);

                        // Show WAN menu again
                        await this.handleWANMenu({ message: { chat: { id: chatId } }, data: `wan_menu_${deviceId}`, id: null });
                    } catch (error) {
                        console.error('Error showing WAN menu after summon error:', error);
                    }
                }, 3000);
            }

        } catch (error) {
            console.error('Error summoning WAN parameters:', error);

            // Show error message
            const errorMsg = await this.bot.sendMessage(chatId,
                `❌ *Error Summoning WAN Parameters*\n\nAn unexpected error occurred: ${error.message}\n\nPlease try again or contact support.`,
                {
                    parse_mode: 'Markdown',
                    reply_markup: {
                        inline_keyboard: [[{ text: '🔄 Try Again', callback_data: `summon_wan_${deviceId}` }]]
                    }
                }
            );

            // Delete error message after 3 seconds, then show WAN menu and delete loading
            setTimeout(async () => {
                try {
                    await this.bot.deleteMessage(chatId, errorMsg.message_id);
                    if (loadingMsg) {
                        await this.bot.deleteMessage(chatId, loadingMsg.message_id);
                    }

                    // Show WAN menu again
                    await this.handleWANMenu({ message: { chat: { id: chatId } }, data: `wan_menu_${deviceId}`, id: null });
                } catch (error) {
                    console.error('Error showing WAN menu after summon exception:', error);
                }
            }, 3000);
        }
    }

    formatWanMenu(detail) {
        if (!detail || !detail.wanConnections || detail.wanConnections.length === 0) {
            return '🌐 *WAN Connections*\n\nNo WAN connections found on this device.\n\nUse the buttons below to add new connections.';
        }

        let message = '🌐 *WAN Connections*\n\n';

        detail.wanConnections.forEach((conn, index) => {
            const statusIcon = this.getStatusIcon(conn);
            const nat = this.isWanValueEnabled(conn.natEnabled?.value) ? '✅' : '❌';
            const bindings = this.formatWanBindings(conn);
            const serviceType = conn.serviceType?.value || 'Unknown';
            const vlan = conn.vlanId?.value || 'N/A';

            message += `${index + 1}. ${statusIcon} *${serviceType}*\n`;
            message += `   VLAN: ${vlan} | NAT: ${nat}\n`;
            message += `   Bindings: ${bindings}\n\n`;
        });

        return message;
    }

    // WAN Management Wrapper Functions
    async addWanPPP(deviceId, data) {
        try {
            // Import checkWANDevice function
            const { checkWANDevice } = await import('../check-wan.js');

            // Check WAN device type
            const wanInfo = await checkWANDevice(deviceId);

            if (!wanInfo || !wanInfo.parameterPrefix) {
                return { success: false, error: 'Unable to detect device parameters or WAN information' };
            }

            const prefix = wanInfo.parameterPrefix;
            const connectionConfig = {
                vlanId: data.vlan !== undefined ? parseInt(data.vlan) : 0,
                username: data.username,
                password: data.password,
                bindings: data.bindings
            };

            // Import the appropriate vendor function
            const { addWANPPP_X_HW, addWANPPP_X_CMCC, addWANPPP_X_CT_COM, addWANPPP_X_FH, addWANPPP_X_ZTE_COM, addWANPPP_X_ALU_COM } = await import('../addwanppp.js');

            let result;

            if (prefix === 'X_HW') {
                result = await addWANPPP_X_HW(deviceId, connectionConfig);
            } else if (prefix === 'X_CMCC' || prefix === 'X_CT') {
                result = await addWANPPP_X_CMCC(deviceId, connectionConfig);
            } else if (prefix === 'X_CT-COM') {
                result = await addWANPPP_X_CT_COM(deviceId, connectionConfig);
            } else if (prefix === 'X_FH') {
                result = await addWANPPP_X_FH(deviceId, connectionConfig);
            } else if (prefix === 'X_ZTE-COM') {
                result = await addWANPPP_X_ZTE_COM(deviceId, connectionConfig);
            } else if (prefix === 'X_ALU-COM') {
                result = await addWANPPP_X_ALU_COM(deviceId, connectionConfig);
            } else {
                return { success: false, error: `Unsupported device type: ${prefix} (${wanInfo.vendor})` };
            }

            return { success: true, message: result.message || 'WAN PPP added successfully' };

        } catch (error) {
            console.error('Error adding WAN PPP:', error);
            return { success: false, error: error.message };
        }
    }

    async addWanBridge(deviceId, data) {
        try {
            // Import checkWANDevice function
            const { checkWANDevice } = await import('../check-wan.js');

            // Check WAN device type
            const wanInfo = await checkWANDevice(deviceId);

            if (!wanInfo || !wanInfo.parameterPrefix) {
                return { success: false, error: 'Unable to detect device parameters or WAN information' };
            }

            const prefix = wanInfo.parameterPrefix;
            const connectionConfig = {
                name: 'BRIDGE_WAN_BOT',
                vlanId: data.vlan !== undefined ? parseInt(data.vlan) : 0,
                bindings: data.bindings
            };

            // Import the appropriate vendor function
            const { addWANBridge_X_HW, addWANBridge_X_CMCC, addWANBridge_X_CT_COM, addWANBridge_X_ZTE_COM, addWANBridge_X_FH, addWANBridge_X_ALU_COM } = await import('../addwanbridge.js');

            let result;

            if (prefix === 'X_HW') {
                result = await addWANBridge_X_HW(deviceId, connectionConfig);
            } else if (prefix === 'X_CMCC' || prefix === 'X_CT') {
                result = await addWANBridge_X_CMCC(deviceId, connectionConfig);
            } else if (prefix === 'X_CT-COM') {
                result = await addWANBridge_X_CT_COM(deviceId, connectionConfig);
            } else if (prefix === 'X_FH') {
                result = await addWANBridge_X_FH(deviceId, connectionConfig);
            } else if (prefix === 'X_ZTE-COM') {
                result = await addWANBridge_X_ZTE_COM(deviceId, connectionConfig);
            } else if (prefix === 'X_ALU-COM') {
                result = await addWANBridge_X_ALU_COM(deviceId, connectionConfig);
            } else {
                return { success: false, error: `Unsupported device type: ${prefix} (${wanInfo.vendor})` };
            }

            return { success: true, message: result.message || 'WAN Bridge added successfully' };

        } catch (error) {
            console.error('Error adding WAN Bridge:', error);
            return { success: false, error: error.message };
        }
    }

    // Helper functions for WAN management
    formatWanBindings(conn) {
        // First try to get bindings from lanBinding.normalized (from getdetaildevice.js)
        if (conn.lanBinding && conn.lanBinding.normalized) {
            const normalized = conn.lanBinding.normalized;
            const bindings = [];
            if (normalized.lan1) bindings.push('LAN1');
            if (normalized.lan2) bindings.push('LAN2');
            if (normalized.lan3) bindings.push('LAN3');
            if (normalized.lan4) bindings.push('LAN4');
            if (normalized.ssid1) bindings.push('SSID1');
            if (normalized.ssid2) bindings.push('SSID2');
            if (normalized.ssid3) bindings.push('SSID3');
            if (normalized.ssid4) bindings.push('SSID4');
            if (normalized.ssid5) bindings.push('SSID5');
            if (normalized.ssid6) bindings.push('SSID6');
            if (normalized.ssid7) bindings.push('SSID7');
            if (normalized.ssid8) bindings.push('SSID8');
            return bindings.length > 0 ? bindings.join(', ') : 'None';
        }

        // Fallback: try direct fields (legacy support)
        const bindings = [];
        if (conn.lan1?.value === 1) bindings.push('LAN1');
        if (conn.lan2?.value === 1) bindings.push('LAN2');
        if (conn.lan3?.value === 1) bindings.push('LAN3');
        if (conn.lan4?.value === 1) bindings.push('LAN4');
        if (conn.ssid1?.value === 1) bindings.push('SSID1');
        if (conn.ssid2?.value === 1) bindings.push('SSID2');
        if (conn.ssid3?.value === 1) bindings.push('SSID3');
        if (conn.ssid4?.value === 1) bindings.push('SSID4');
        if (conn.ssid5?.value === 1) bindings.push('SSID5');
        if (conn.ssid6?.value === 1) bindings.push('SSID6');
        if (conn.ssid7?.value === 1) bindings.push('SSID7');
        if (conn.ssid8?.value === 1) bindings.push('SSID8');
        return bindings.length > 0 ? bindings.join(', ') : 'None';
    }

    isWanValueEnabled(value) {
        return value === 1 || value === true || value === '1' || value === 'true' || value === 'TRUE';
    }

    getStatusIcon(conn) {
        const status = conn.connectionStatus?.value || 'Unknown';
        if (status.toLowerCase().includes('connected')) return '🟢';
        if (status.toLowerCase().includes('connecting')) return '🟡';
        if (status.toLowerCase().includes('disconnected')) return '🔴';
        return '⚪';
    }

    createWanMenuKeyboard(deviceId) {
        return {
            inline_keyboard: [
                [
                    { text: '🔄 Summon WAN', callback_data: `summon_wan_${deviceId}` }
                ],
                [
                    { text: '➕ Add PPP', callback_data: `wan_add_ppp_${deviceId}` },
                    { text: '➕ Add Bridge', callback_data: `wan_add_bridge_${deviceId}` }
                ],
                [
                    { text: '🗑 Delete WAN', callback_data: `wan_del_menu_${deviceId}` }
                ],
                [{ text: '⬅️ Back to Device', callback_data: `detail_${deviceId}` }]
            ]
        };
    }

    createBindingKeyboard(bindings) {
        const rows = [
            [
                { text: (bindings.lan1 ? '✅ ' : '❌ ') + 'LAN1', callback_data: 'wan_bind_toggle_lan1' },
                { text: (bindings.lan2 ? '✅ ' : '❌ ') + 'LAN2', callback_data: 'wan_bind_toggle_lan2' },
                { text: (bindings.lan3 ? '✅ ' : '❌ ') + 'LAN3', callback_data: 'wan_bind_toggle_lan3' },
                { text: (bindings.lan4 ? '✅ ' : '❌ ') + 'LAN4', callback_data: 'wan_bind_toggle_lan4' }
            ],
            [
                { text: (bindings.ssid1 ? '✅ ' : '❌ ') + 'SSID1', callback_data: 'wan_bind_toggle_ssid1' },
                { text: (bindings.ssid2 ? '✅ ' : '❌ ') + 'SSID2', callback_data: 'wan_bind_toggle_ssid2' },
                { text: (bindings.ssid3 ? '✅ ' : '❌ ') + 'SSID3', callback_data: 'wan_bind_toggle_ssid3' },
                { text: (bindings.ssid4 ? '✅ ' : '❌ ') + 'SSID4', callback_data: 'wan_bind_toggle_ssid4' }
            ],
            [
                { text: (bindings.ssid5 ? '✅ ' : '❌ ') + 'SSID5', callback_data: 'wan_bind_toggle_ssid5' },
                { text: (bindings.ssid6 ? '✅ ' : '❌ ') + 'SSID6', callback_data: 'wan_bind_toggle_ssid6' },
                { text: (bindings.ssid7 ? '✅ ' : '❌ ') + 'SSID7', callback_data: 'wan_bind_toggle_ssid7' },
                { text: (bindings.ssid8 ? '✅ ' : '❌ ') + 'SSID8', callback_data: 'wan_bind_toggle_ssid8' }
            ],
            [
                { text: '✅ Done', callback_data: 'wan_bind_done' }
            ]
        ];
        return { inline_keyboard: rows };
    }
}

export default TelegramBotServer;
