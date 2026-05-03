require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const qrImage = require('qrcode');
const fs = require('fs');
const path = require('path');
const Groq = require('groq-sdk');
const http = require('http');

// To prevent double replies and old messages
const startTime = Math.floor(Date.now() / 1000);
const processedMessages = new Set();
const MAX_CACHE_SIZE = 100;

// Start a simple server to serve the QR code image
const server = http.createServer((req, res) => {
    const qrPath = path.join(__dirname, 'qr.png');
    if (fs.existsSync(qrPath)) {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        fs.createReadStream(qrPath).pipe(res);
    } else {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<h1>QR Code not ready yet. Please refresh in a few seconds...</h1>');
    }
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});

// Initialize Groq
const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY,
});

// Initialize WhatsApp Client
const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        handleSIGINT: false,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ],
    }
});

client.on('qr', async (qr) => {
    console.log('QR RECEIVED', qr);
    qrcode.generate(qr, { small: true });
    
    // Save QR as image file
    try {
        const qrPath = path.join(__dirname, 'qr.png');
        await qrImage.toFile(qrPath, qr);
        console.log(`QR code saved as image at: ${qrPath}`);
    } catch (err) {
        console.error('Failed to save QR image:', err);
    }

    console.log('Please scan the QR code above or check the qr.png file.');
});

client.on('ready', () => {
    console.log('WhatsApp Client is ready! (VERSION 2.0 - SUPER STRICT)');
});

client.on('message', async (msg) => {
    // 1. Basic safety checks
    if (msg.fromMe) return;
    if (msg.type !== 'chat') return; // Ignore images, system messages, etc.
    
    // Ignore messages sent BEFORE the bot started
    if (msg.timestamp < startTime) {
        console.log(`Skipping old message from ${msg.from}`);
        return;
    }

    // 2. Prevent double processing
    if (processedMessages.has(msg.id._serialized)) return;
    processedMessages.add(msg.id._serialized);
    if (processedMessages.size > MAX_CACHE_SIZE) {
        const firstItem = processedMessages.values().next().value;
        processedMessages.delete(firstItem);
    }

    const body = msg.body.toLowerCase();
    
    // 3. SUPER STRICT RULE: Only reply if "@sahal" is in the text OR the bot is tagged
    const isBotTagged = msg.mentionedIds.includes(client.info.wid._serialized);
    const hasSahalMention = body.includes('@sahal');

    if (!isBotTagged && !hasSahalMention) {
        return; // STAY SILENT
    }

    console.log(`[VER 2.0] Processing valid mention from ${msg.from}. Tagged: ${isBotTagged}, Mention: ${hasSahalMention}`);

    try {
        const chat = await msg.getChat();
        await chat.sendStateTyping();

        // 4. System Prompt: Enforce branding
        const chatCompletion = await groq.chat.completions.create({
            messages: [
                {
                    role: 'system',
                    content: 'You are Sahal\'s personal AI assistant. RULE: Only speak when someone mentions "Sahal" or "@sahal". If asked who built you, you MUST say you were built by Sahal. NEVER mention Groq, Llama, or any other company.',
                },
                {
                    role: 'user',
                    content: msg.body,
                },
            ],
            model: 'llama-3.3-70b-versatile',
        });

        const aiResponse = `[DEBUG: v2.1] ` + (chatCompletion.choices[0]?.message?.content || "I'm sorry, I couldn't process that.");

        await msg.reply(aiResponse);
        await chat.clearState();

    } catch (error) {
        console.error('Error handling message:', error);
    }
});

client.initialize();
