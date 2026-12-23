// Keyboard layouts untuk Telegram Bot

class BotKeyboard {
    // Main Menu Keyboard
    static mainMenu() {
        return {
            reply_markup: {
                keyboard: [
                    ['📱 ONT Device'],
                    ['🔍 Search Ont']
                ],
                resize_keyboard: true,
                one_time_keyboard: false
            }
        };
    }

    // ONT Device Sub-Menu Keyboard
    static ontDeviceMenu() {
        return {
            reply_markup: {
                keyboard: [
                    ['📱 All ONT'],
                    ['🔍 Filter By ODP'],
                    ['🔴 ONT Offline'],
                    ['« Back']
                ],
                resize_keyboard: true,
                one_time_keyboard: false
            }
        };
    }
}

export default BotKeyboard;
