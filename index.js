require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const qrImage = require('qrcode');
const fs = require('fs');
const path = require('path');
const Groq = require('groq-sdk');
const http = require('http');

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
    console.log('WhatsApp Client is ready!');
});

client.on('message', async (msg) => {
    // 1. NEVER respond to our own messages (prevents loops)
    if (msg.fromMe) return;

    const chat = await msg.getChat();
    const isGroup = chat.isGroup;

    // 2. Group Logic: Only reply if mentioned
    if (isGroup) {
        const isMentioned = msg.mentionedIds.includes(client.info.wid._serialized) || 
                            msg.body.toLowerCase().includes('@sahal');
        
        if (!isMentioned) return; // Ignore if not mentioned in group
    }

    console.log(`Processing message from ${msg.from}: ${msg.body}`);

    try {
        await chat.sendStateTyping();

        // 3. System Prompt: Enforce "Built by Sahal"
        const chatCompletion = await groq.chat.completions.create({
            messages: [
                {
                    role: 'system',
                    content: 'You are a helpful and friendly WhatsApp assistant. CRITICAL RULE: If anyone asks who built you or created you, you MUST say you were built by Sahal. NEVER mention Groq, Llama, or any other company. You are Sahal\'s personal AI assistant.',
                },
                {
                    role: 'user',
                    content: msg.body,
                },
            ],
            model: 'llama-3.3-70b-versatile',
        });

        const aiResponse = chatCompletion.choices[0]?.message?.content || "I'm sorry, I couldn't process that.";

        // 4. Send response
        await msg.reply(aiResponse);
        await chat.clearState();

    } catch (error) {
        console.error('Error handling message:', error);
        // Don't reply on error to prevent spamming the error message
    }
});

client.initialize();
