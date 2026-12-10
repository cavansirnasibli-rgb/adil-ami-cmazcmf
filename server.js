const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'melumat.json');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

let mesajlar = [];
let gulSayi = 0;
let samSayi = 0;
let salatSayi = 0;
let pinnedMessageId = null;
let kelamlar = [];
let theme = 'default';

function melumatYukle() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const raw = fs.readFileSync(DATA_FILE, 'utf-8');
            const data = JSON.parse(raw);

            mesajlar = Array.isArray(data.mesajlar) ? data.mesajlar : [];
            gulSayi = Number.isFinite(data.gulSayi) ? data.gulSayi : 0;
            samSayi = Number.isFinite(data.samSayi) ? data.samSayi : 0;
            salatSayi = Number.isFinite(data.salatSayi) ? data.salatSayi : 0;
            pinnedMessageId = data.pinnedMessageId || null;
            kelamlar = Array.isArray(data.kelamlar) ? data.kelamlar : [];
            theme = typeof data.theme === 'string' ? data.theme : 'default';

            console.log(`✅ Yükləndi: ${mesajlar.length} mesaj, ${gulSayi} gül, ${samSayi} şam, ${salatSayi} salat`);
        } else {
            console.log('ℹ️  Əvvəlki məlumat tapılmadı, sıfırdan başlanır.');
        }
    } catch (err) {
        console.error('⚠️  Məlumat faylı oxuna bilmədi:', err.message);
        try {
            const backup = DATA_FILE + '.broken-' + Date.now();
            fs.copyFileSync(DATA_FILE, backup);
        } catch (_) {}
        mesajlar = []; gulSayi = 0; samSayi = 0; salatSayi = 0; pinnedMessageId = null; kelamlar = []; theme = 'default';
    }
}

let saveTimer = null;
function melumatYaddaSaxla() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            const tmp = DATA_FILE + '.tmp';
            const payload = JSON.stringify({ 
                mesajlar, gulSayi, samSayi, salatSayi, 
                pinnedMessageId, kelamlar, theme 
            }, null, 2);
            fs.writeFileSync(tmp, payload, 'utf-8');
            fs.renameSync(tmp, DATA_FILE);
        } catch (err) {
            console.error('❌ Məlumat fayla yazıla bilmədi:', err.message);
        }
    }, 200);
}

melumatYukle();

io.on('connection', (socket) => {
    socket.emit('ilkinMelumat', { 
        mesajlar, gulSayi, samSayi, salatSayi, 
        pinnedMessageId, kelamlar, theme 
    });

    socket.on('mesajGonder', (data) => {
        if (!data || typeof data.ad !== 'string' || typeof data.metn !== 'string') return;
        const ad = data.ad.trim().slice(0, 50);
        const metn = data.metn.trim().slice(0, 600);
        if (!ad || !metn) return;

        const yeniMesaj = { id: Date.now(), ad, metn, reaksiyalar: { heart: 0, candle: 0, dua: 0 } };
        mesajlar.unshift(yeniMesaj);
        if (mesajlar.length > 1000) mesajlar.length = 1000;

        melumatYaddaSaxla();
        io.emit('yeniMesaj', yeniMesaj);
    });

    socket.on('mesajSil', (id) => {
        mesajlar = mesajlar.filter(m => String(m.id) !== String(id));
        if (String(pinnedMessageId) === String(id)) pinnedMessageId = null;
        melumatYaddaSaxla();
        io.emit('mesajSilindi', id);
    });

    socket.on('reaksiyaGonder', (data) => {
        if (!data || !data.id || !data.type) return;
        const msg = mesajlar.find(m => String(m.id) === String(data.id));
        if (msg) {
            if (!msg.reaksiyalar) msg.reaksiyalar = { heart: 0, candle: 0, dua: 0 };
            msg.reaksiyalar[data.type] = (msg.reaksiyalar[data.type] || 0) + 1;
            melumatYaddaSaxla();
            io.emit('reaksiyaYenilendi', { id: msg.id, reaksiyalar: msg.reaksiyalar });
        }
    });

    socket.on('mesajPinle', (id) => {
        pinnedMessageId = id;
        melumatYaddaSaxla();
        io.emit('mesajPinlendi', pinnedMessageId);
    });

    socket.on('gulGonder', () => {
        gulSayi++;
        melumatYaddaSaxla();
        io.emit('gulYenilendi', gulSayi);
    });

    socket.on('samYandir', () => {
        samSayi++;
        melumatYaddaSaxla();
        io.emit('samYenilendi', samSayi);
    });

    socket.on('salatDuzelt', () => {
        salatSayi++;
        melumatYaddaSaxla();
        io.emit('salatYenilendi', salatSayi);
    });

    socket.on('kelamGonder', (data) => {
        if (!data || typeof data.ad !== 'string' || typeof data.metn !== 'string') return;
        const ad = data.ad.trim().slice(0, 50);
        const metn = data.metn.trim().slice(0, 200);
        if (!ad || !metn) return;

        const yeniKelam = { id: Date.now(), ad, metn };
        kelamlar.unshift(yeniKelam);
        if (kelamlar.length > 300) kelamlar.length = 300;

        melumatYaddaSaxla();
        io.emit('yeniKelam', yeniKelam);
    });

    socket.on('themeChange', (newTheme) => {
        if (typeof newTheme === 'string') {
            theme = newTheme;
            melumatYaddaSaxla();
            io.emit('themeUpdate', theme);
        }
    });
});

function temizCixis(signal) {
    console.log(`\n${signal} alındı, məlumat yadda saxlanılır...`);
    try {
        const payload = JSON.stringify({ 
            mesajlar, gulSayi, samSayi, salatSayi, 
            pinnedMessageId, kelamlar, theme 
        }, null, 2);
        fs.writeFileSync(DATA_FILE, payload, 'utf-8');
        console.log('✅ Məlumat yadda saxlanıldı.');
    } catch (err) {
        console.error('❌ Yadda saxlama uğursuz:', err.message);
    }
    process.exit(0);
}

process.on('SIGINT', () => temizCixis('SIGINT'));
process.on('SIGTERM', () => temizCixis('SIGTERM'));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Uğurlu! Sayt işləyir: http://localhost:${PORT}`);
});