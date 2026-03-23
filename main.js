const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const pdfParse = require('pdf-parse');
const XLSX = require('xlsx');

// Пишем в файл, что main.js выполняется
const logFile = path.join(app.getPath('temp'), 'pdf_to_excel_main_start.txt');
fs.writeFileSync(logFile, 'main.js started at ' + new Date().toISOString() + '\n');

function createWindow() {
    const win = new BrowserWindow({
        width: 800,
        height: 600,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });
    const indexPath = path.join(__dirname, 'index.html');
    console.log('Loading index.html from:', indexPath);
    // Записываем в лог-файл
    fs.appendFileSync(logFile, 'Loading index.html from: ' + indexPath + '\n');
    if (!fs.existsSync(indexPath)) {
        console.error('index.html not found!');
        fs.appendFileSync(logFile, 'ERROR: index.html not found!\n');
        dialog.showErrorBox('Ошибка', 'index.html не найден!');
        return;
    }
    win.loadFile('index.html');
    win.webContents.openDevTools();
    win.on('ready-to-show', () => {
        win.show();
        win.focus();
    });
}

app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('convert-pdf', async (event, filePath) => {
    const errorLogPath = path.join(app.getPath('userData'), 'error.log');
    try {
        const dataBuffer = fs.readFileSync(filePath);
        const pdfData = await pdfParse(dataBuffer);
        const fullText = pdfData.text;

        const lines = fullText.split('\n').map(l => l.trim()).filter(l => l.length > 0);

        const startIndices = [];
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes('Трехсвятская,12 Паб')) {
                startIndices.push(i);
            }
        }

        const allItems = [];

        for (let idx = 0; idx < startIndices.length; idx++) {
            const start = startIndices[idx];
            const end = (idx + 1 < startIndices.length) ? startIndices[idx + 1] : lines.length;

            const blockLines = lines.slice(start + 1, end);

            const nameEndIdx = blockLines.findIndex(l => l.includes('о наименований'));
            if (nameEndIdx === -1) continue;

            const nameCandidates = blockLines.slice(0, nameEndIdx);
            const itemNames = [];
            for (const line of nameCandidates) {
                const skipWords = ['сир:', 'подпись', 'расшифровка', 'рублей', 'копеек', 'на сумму', 'разделение:', 'ИП Макаровский', 'Батино', 'ул'];
                let skip = false;
                for (const word of skipWords) {
                    if (line.includes(word)) {
                        skip = true;
                        break;
                    }
                }
                if (skip) continue;
                if (/^\d+$/.test(line) || /^\d+[,.]\d+$/.test(line)) continue;
                if (line.length > 2) {
                    itemNames.push(line);
                }
            }

            const tableStartIdx = blockLines.findIndex(l => /Количество\s+Цена\s+Сумма/i.test(l));
            if (tableStartIdx === -1) continue;

            const tableRegex = /(\d+)\s*шт\s*(\d+[,.]\d{2})\s*\d+[,.]\d{2}/i;
            const tableRows = [];
            for (let i = tableStartIdx + 1; i < blockLines.length; i++) {
                const line = blockLines[i];
                if (line.includes('Итого:')) break;
                const match = line.match(tableRegex);
                if (match) {
                    tableRows.push({
                        qty: parseInt(match[1], 10),
                        price: match[2]
                    });
                }
            }

            const minLen = Math.min(itemNames.length, tableRows.length);
            for (let i = 0; i < minLen; i++) {
                const qty = tableRows[i].qty;
                const priceStr = tableRows[i].price;
                const priceNum = parseFloat(priceStr.replace(',', '.'));
                const total = qty * priceNum;
                allItems.push({
                    name: itemNames[i],
                    qty: qty,
                    total: total.toFixed(2).replace('.', ',')
                });
            }
        }

        if (allItems.length === 0) {
            const allRows = lines.map(line => [line]);
            const workbook = XLSX.utils.book_new();
            const worksheet = XLSX.utils.aoa_to_sheet(allRows);
            XLSX.utils.book_append_sheet(workbook, worksheet, 'PDF Content');
            const outputPath = filePath.replace(/\.pdf$/i, '_converted.xlsx');
            XLSX.writeFile(workbook, outputPath);
            return { success: true, outputPath };
        }

        const dataForExcel = [['Наименование', 'Количество', 'Сумма']];
        for (const item of allItems) {
            dataForExcel.push([item.name, item.qty, item.total]);
        }

        const workbook = XLSX.utils.book_new();
        const worksheet = XLSX.utils.aoa_to_sheet(dataForExcel);
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Товары');

        const outputPath = filePath.replace(/\.pdf$/i, '_converted.xlsx');
        XLSX.writeFile(workbook, outputPath);

        return { success: true, outputPath };
    } catch (error) {
        const errorMsg = `[${new Date().toISOString()}] ${error.stack || error.message}\n`;
        fs.appendFileSync(errorLogPath, errorMsg);
        dialog.showErrorBox('Ошибка конвертации', error.message);
        return { success: false, error: error.message };
    }
});