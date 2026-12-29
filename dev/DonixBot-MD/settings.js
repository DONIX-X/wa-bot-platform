const settings = {
  packname: 'Donix Bot MD',
  author: 'DONIX',
  botName: process.env.BOT_NAME || "Donix Bot MD",
  botOwner: 'DONIX', // Your name
  ownerNumber: process.env.OWNER_NUMBER || '918086196892', //Set your number here without + symbol, just add country code & number without any space
  giphyApiKey: 'qnl7ssQChTdPjsKta2Ax2LMaGXz303tq',
  commandMode: process.env.COMMAND_MODE || "private",
  instanceId: process.env.INSTANCE_ID || null,
  startupNotifyChatId: "",
  maxStoreMessages: 20,
  storeWriteInterval: 30000,
  description: "This is a bot for managing group commands and automating tasks.",
  version: "1.0.7",
  channelLink: "https://whatsapp.com/channel/0029Vb9eTDY1CYoMSAu3Jv0o",
  updateZipUrl: "https://github.com/DONIX-X/DonixBot-MD/archive/refs/heads/main.zip",
};

module.exports = settings;
