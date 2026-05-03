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
    // Basic check to see if the message is from a person (not a status or group, unless you want that)
    // For now, let's respond to everything that isn't from the bot itself
    if (msg.fromMe) return;

    console.log(`Message from ${msg.from}: ${msg.body}`);

    try {
        // Show "typing" state
        const chat = await msg.getChat();
        await chat.sendStateTyping();

        // Get AI response from Groq
        const chatCompletion = await groq.chat.completions.create({
            messages: [
                {
                    role: 'system',
                    content: 'You are a helpful and friendly WhatsApp assistant.',
                },
                {
                    role: 'user',
                    content: msg.body,
                },
            ],
            model: 'llama-3.3-70b-versatile', // You can change this to other available models
        });

        const aiResponse = chatCompletion.choices[0]?.message?.content || "I'm sorry, I couldn't process that.";

        // Send the response back
        await msg.reply(aiResponse);
        
        // Stop "typing" state
        await chat.clearState();

    } catch (error) {
        console.error('Error handling message:', error);
        await msg.reply("Oops! Something went wrong while processing your request.");
    }
});

client.initialize();
